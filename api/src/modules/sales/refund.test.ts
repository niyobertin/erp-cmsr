import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from './sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
const counters = new Map<string, number>();

function signing() {
  return (body: Record<string, unknown>) => {
    const next = (key: string) => {
      const value = (counters.get(key) ?? 0) + 1;
      counters.set(key, value);
      return value;
    };
    return vsdcOk({
      rcptNo: next(`${body.salesTyCd}${body.rcptTyCd}`),
      intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      rcptSign: 'TQZMKL57AGBMSTPO',
      totRcptNo: next('total'),
      vsdcRcptPbctDate: '20261210100000',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
  };
}

async function sell(itemId: string, qty: string, amount: string) {
  const response = await request(app)
    .post('/api/v1/sales/invoices')
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ lines: [{ itemId, qty }], payments: [{ methodCd: '01', amount }] })
    .expect(201);
  return response.body.invoice as { id: string; invcNo: number };
}

function refund(invoiceId: string, itemId: string, qty: number, amount: number, auth = setup.admin.auth, key = randomUUID(), methodCd = '01') {
  return request(app)
    .post(`/api/v1/sales/invoices/${invoiceId}/refund`)
    .set(auth)
    .set('Idempotency-Key', key)
    .send({
      lines: [{ lineId: itemId, qty }],
      refundReasonCd: '01',
      justification: 'Customer returned the goods',
      recipientName: 'Jean Customer',
      payments: [{ methodCd, amount }],
    });
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, signing());
  setup = await createCompanyWithDevice(vsdc.url, 'REFUND TEST LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
});

afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('normal refund NR (CMSR-51, T12/T13)', () => {
  it('tells RRA how the refund was paid, not always cash', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Refunded by mobile money', defaultPrice: '1180' });
    await stockIn(setup, [{ itemId: item.id, qty: 2 }]);
    const sale = await sell(item.id, '2', '2360');
    const response = await refund(sale.id, item.id, 1, 1180, setup.admin.auth, randomUUID(), '06').expect(201);
    expect(vsdc.bodies(SAVE_SALES_PATH).at(-1)).toMatchObject({ rcptTyCd: 'R', pmtTyCd: '06' });
    expect(response.body.invoice.paymentTypeCd).toBe('06');
    const unknown = await refund(sale.id, item.id, 1, 1180, setup.admin.auth, randomUUID(), '99').expect(422);
    expect(unknown.body.error.code).toBe('RRA_CODE_INVALID');
  });

  it('signs a partial NR with the refunded quantity\'s taxes and prints REFUND, the reference and minus signs', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Refund item', defaultPrice: '1180' });
    await stockIn(setup, [{ itemId: item.id, qty: 5 }]);
    const sale = await sell(item.id, '3', '3540');
    const saleSignature = await prisma.invoiceSignature.findUniqueOrThrow({ where: { invoiceId: sale.id } });

    const response = await refund(sale.id, item.id, 1, 1180).expect(201);
    const sent = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;
    expect(sent).toMatchObject({
      salesTyCd: 'N',
      rcptTyCd: 'R',
      salesSttsCd: '05',
      orgInvcNo: sale.invcNo,
      invcNo: response.body.invoice.invcNo,
      rfdRsnCd: '01',
      totItemCnt: 1,
      taxblAmtB: 1180,
      taxRtB: 18,
      taxAmtB: 180,
      totTaxblAmt: 1180,
      totTaxAmt: 180,
      totAmt: 1180,
    });
    expect(sent.itemList).toEqual([expect.objectContaining({ qty: 1, prc: 1180, taxblAmt: 1180, taxAmt: 180, totAmt: 1180 })]);
    expect(response.body.invoice).toMatchObject({ label: 'NR', status: 'APPROVED' });

    const text: string = response.body.receiptText;
    expect(text).toContain('REFUND');
    expect(text).toContain('REF. NORMAL RECEIPT#:');
    expect(text).toContain(`${saleSignature.rcptNo}/${saleSignature.totRcptNo} NS`);
    // Every amount on a refund is printed with a minus sign (RRA #56).
    const amountLines = text.split('\n').filter((line) => /^(TOTAL|CASH)/.test(line));
    expect(amountLines.length).toBeGreaterThanOrEqual(5);
    for (const line of amountLines) expect(line).toMatch(/-\d+\.\d{2}$/);
    expect(text).toMatch(/-1180\.00B$/m);

    expect(await prisma.refundLog.count({ where: { invoiceId: response.body.invoice.id } })).toBe(1);
    expect(
      await prisma.stockMovement.count({ where: { sourceType: 'REFUND', sourceId: response.body.invoice.id } }),
    ).toBe(1);
  });

  it('never refunds more than was sold: quantities add up across refunds of the same sale', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Twice refunded', defaultPrice: '500' });
    await stockIn(setup, [{ itemId: item.id, qty: 5 }]);
    const sale = await sell(item.id, '2', '1000');

    await refund(sale.id, item.id, 1, 500).expect(201);
    await refund(sale.id, item.id, 1, 500).expect(201);
    const third = await refund(sale.id, item.id, 1, 500).expect(422);
    expect(third.body.error.code).toBe('REFUND_EXCEEDS_AVAILABLE');

    const originalLine = await prisma.salesInvoiceLine.findFirstOrThrow({ where: { invoiceId: sale.id, itemId: item.id } });
    expect(originalLine.refundedQty?.toFixed(3)).toBe('2.000');
    const refunds = await prisma.salesInvoice.findMany({ where: { originalInvoiceId: sale.id, receiptType: 'REFUND' }, include: { lines: true } });
    expect(refunds).toHaveLength(2);
    for (const nr of refunds) expect(nr.lines[0]!.refundedQty?.toFixed(3) ?? '0.000').toBe('0.000');
  });

  it('serialises concurrent refunds of the same sale: only one gets the last unit', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Raced item', defaultPrice: '700' });
    await stockIn(setup, [{ itemId: item.id, qty: 2 }]);
    const sale = await sell(item.id, '1', '700');
    const results = await Promise.all([refund(sale.id, item.id, 1, 700), refund(sale.id, item.id, 1, 700)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    expect(await prisma.salesInvoice.count({ where: { originalInvoiceId: sale.id, status: 'APPROVED' } })).toBe(1);
  });

  it('a failed signature releases the quantity for a later refund', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Retry item', defaultPrice: '300' });
    await stockIn(setup, [{ itemId: item.id, qty: 2 }]);
    const sale = await sell(item.id, '1', '300');
    vsdc.reply(SAVE_SALES_PATH, () => vsdcOk(null, '910'));
    const refused = await refund(sale.id, item.id, 1, 300);
    vsdc.reply(SAVE_SALES_PATH, signing());
    expect(refused.status).toBeGreaterThanOrEqual(400);
    await refund(sale.id, item.id, 1, 300).expect(201);
  });

  it('needs sales.refund: a cashier cannot refund', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Cashier item', defaultPrice: '100' });
    await stockIn(setup, [{ itemId: item.id, qty: 1 }]);
    const sale = await sell(item.id, '1', '100');
    const cashier = await createTestUser({ role: 'Cashier', branchIds: [setup.hq.id] });
    await refund(sale.id, item.id, 1, 100, cashier.auth).expect(403);
  });
});
