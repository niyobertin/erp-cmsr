import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CODE_CLASSES } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from './sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let counters: Map<string, number>;

function signing() {
  return (body: Record<string, unknown>) => {
    const next = (key: string) => {
      counters.set(key, (counters.get(key) ?? 0) + 1);
      return counters.get(key)!;
    };
    return vsdcOk({
      rcptNo: next(`${body.salesTyCd}${body.rcptTyCd}`),
      intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      rcptSign: 'TQZMKL57AGBMSTPO',
      totRcptNo: next('total'),
      vsdcRcptPbctDate: '20261203070000',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
  };
}

async function createSale() {
  const item = await createSaleItem(setup.company.id, { defaultPrice: '1000' });
  await stockIn(setup, [{ itemId: item.id, qty: 5 }]);
  const response = await request(app)
    .post('/api/v1/sales/invoices')
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send({
      lines: [{ itemId: item.id, qty: 1 }],
      payments: [{ methodCd: '01', amount: '1000' }],
    })
    .expect(201);
  return response.body.invoice as {
    id: string;
    invcNo: number;
    lines: { itemId: string }[];
    label: string;
  };
}

async function createCopy(id: string, key = randomUUID()) {
  return request(app)
    .post(`/api/v1/sales/invoices/${id}/copy`)
    .set(setup.admin.auth)
    .set('Idempotency-Key', key)
    .send({})
    .expect(201);
}

beforeAll(async () => {
  await seedSaleCodeLists();
  await prisma.codeClass.upsert({
    where: { cls: CODE_CLASSES.REFUND_REASON },
    create: { cls: CODE_CLASSES.REFUND_REASON, name: 'Refund reason' },
    update: {},
  });
  await prisma.code.upsert({
    where: { cls_cd: { cls: CODE_CLASSES.REFUND_REASON, cd: '01' } },
    create: { cls: CODE_CLASSES.REFUND_REASON, cd: '01', name: 'Return', active: true },
    update: { active: true },
  });
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'COPY RECEIPTS LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
});
beforeEach(() => {
  counters = new Map();
  vsdc.reply(SAVE_SALES_PATH, signing());
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster'])
    vsdc.reply(path, () => vsdcOk(null));
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('copy receipts (CMSR-52, T15)', () => {
  it('creates a CS from NS using the source payload data, journals it and leaves stock unchanged', async () => {
    const original = await createSale();
    const originalBody = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    const movementsBefore = await prisma.stockMovement.count({ where: { branchId: setup.hq.id } });
    const outboxBefore = await prisma.outbox.count({ where: { branchId: setup.hq.id } });

    const created = await createCopy(original.id);
    const copy = created.body as {
      invoice: {
        id: string;
        invcNo: number;
        label: string;
        status: string;
        totals: { totAmt: string };
        lines: { itemId: string; qty: string; totalAmt: string }[];
        payments: { methodCd: string; amount: string }[];
        signature: { label: string };
      };
      receiptText: string;
    };
    const copyBody = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    expect(copyBody).toStrictEqual({
      ...originalBody,
      invcNo: copy.invoice.invcNo,
      orgInvcNo: original.invcNo,
      salesTyCd: 'C',
      cfmDt: expect.stringMatching(/^\d{14}$/),
    });
    expect(copy.invoice).toMatchObject({
      status: 'APPROVED',
      label: 'CS',
      signature: { label: 'CS' },
      totals: { totAmt: '1000.00' },
      lines: [{ itemId: original.lines[0]!.itemId, qty: '1.000', totalAmt: '1000.00' }],
      payments: [{ methodCd: '01', amount: '1000.00' }],
    });
    expect(copy.receiptText).toContain('COPY');
    expect(copy.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    const stored = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: copy.invoice.id } });
    expect(stored.originalInvoiceId).toBe(original.id);
    expect(stored.salesType).toBe('COPY');
    expect(await prisma.stockMovement.count({ where: { branchId: setup.hq.id } })).toBe(
      movementsBefore,
    );
    expect(await prisma.outbox.count({ where: { branchId: setup.hq.id } })).toBe(outboxBefore);

    const copies = await request(app)
      .get(`/api/v1/sales/invoices/${original.id}/copies`)
      .set(setup.admin.auth)
      .expect(200);
    expect(copies.body).toMatchObject([
      {
        id: copy.invoice.id,
        label: 'CS',
        status: 'APPROVED',
        issuedBy: expect.any(String),
        signature: { label: 'CS', rcptNo: 1, totRcptNo: 2 },
      },
    ]);

    await request(app)
      .post(`/api/v1/sales/invoices/${copy.invoice.id}/print`)
      .set(setup.admin.auth)
      .send({ transport: 'BROWSER', format: 'MM80' })
      .expect(200)
      .expect((res) => expect(res.body.receiptHtml).toContain('COPY'));

    await request(app)
      .post(`/api/v1/sales/invoices/${original.id}/print`)
      .set(setup.admin.auth)
      .send({ transport: 'BROWSER', format: 'MM80' })
      .expect(200);
    await request(app)
      .post(`/api/v1/sales/invoices/${original.id}/print`)
      .set(setup.admin.auth)
      .send({ transport: 'BROWSER', format: 'MM80' })
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('ALREADY_PRINTED'));
  });

  it('creates a CR from NR, changes only copy identity fields, and has no stock effect', async () => {
    const originalSale = await createSale();
    const saleBody = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    const refund = await request(app)
      .post(`/api/v1/sales/invoices/${originalSale.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: [{ lineId: originalSale.lines[0]!.itemId, qty: 1 }],
        refundReasonCd: '01',
        justification: 'Customer returned the item',
        recipientName: 'Customer',
        payments: [{ methodCd: '01', amount: 1000 }],
      })
      .expect(201);
    const nr = refund.body.invoice as { id: string; invcNo: number; label: string };
    expect(nr.label).toBe('NR');
    const refundBody = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    const movementsBefore = await prisma.stockMovement.count({ where: { branchId: setup.hq.id } });

    const created = await createCopy(nr.id);
    const copy = created.body as {
      invoice: {
        id: string;
        invcNo: number;
        label: string;
        status: string;
        signature: { label: string };
      };
      receiptText: string;
    };
    const copyBody = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    expect(refundBody.orgInvcNo).toBe(originalSale.invcNo);
    expect(copyBody).toStrictEqual({
      ...refundBody,
      invcNo: copy.invoice.invcNo,
      orgInvcNo: nr.invcNo,
      salesTyCd: 'C',
      cfmDt: expect.stringMatching(/^\d{14}$/),
    });
    expect(copy.invoice).toMatchObject({
      label: 'CR',
      status: 'APPROVED',
      signature: { label: 'CR' },
    });
    expect(copy.receiptText).toContain('COPY');
    expect(copy.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    // Both the refund and its copy name the sale that was refunded, never the refund itself (CIS).
    expect(copy.receiptText).toMatch(/REF\. NORMAL RECEIPT#:\s+1\/1 NS/);
    for (const id of [nr.id, copy.invoice.id]) {
      const printed = await request(app)
        .post(`/api/v1/sales/invoices/${id}/print`)
        .set(setup.admin.auth)
        .send({ transport: 'BROWSER', format: 'A4' })
        .expect(200);
      expect(printed.body.receiptHtml).toContain('REF. NORMAL RECEIPT#: 1/1 NS');
    }
    expect(await prisma.stockMovement.count({ where: { branchId: setup.hq.id } })).toBe(
      movementsBefore,
    );
    expect(saleBody.salesTyCd).toBe('N');
  });

  it('replays the same request without signing a second copy', async () => {
    const original = await createSale();
    const before = vsdc.bodies(SAVE_SALES_PATH).length;
    const key = randomUUID();
    const first = await createCopy(original.id, key);
    const second = await createCopy(original.id, key);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.invoice.id).toBe(first.body.invoice.id);
    expect(vsdc.bodies(SAVE_SALES_PATH)).toHaveLength(before + 1);
  });
});
