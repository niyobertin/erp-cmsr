import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { testOutbox } from '../../lib/mailer.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { renderInvoiceHtml } from '@cmsr/receipt-renderer';
import { SAVE_SALES_PATH, invoiceTemplate } from './sales.service.js';
import { expireOpenProformas } from './proforma.service.js';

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
      vsdcRcptPbctDate: '20261203093000',
      sdcId: 'SDC010000005',
      mrcNo: 'WIS01006230',
    });
  };
}

function create(body: Record<string, unknown>) {
  return request(app)
    .post('/api/v1/proformas')
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send(body);
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, signing());
  setup = await createCompanyWithDevice(vsdc.url, 'PROFORMA TEST LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
});

afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('Proformas (CMSR-54, T17)', () => {
  it('creates a signed PS without payment or stock side effects and serves an A4 PDF', async () => {
    const item = await createSaleItem(setup.company.id, {
      name: 'No-stock quotation item',
      defaultPrice: '1000',
    });
    const response = await create({
      lines: [{ itemId: item.id, qty: '2' }],
      validUntil: addDaysIso(toKigaliIsoDate(), 30),
    }).expect(201);
    const invoice = response.body.invoice as {
      id: string;
      invcNo: number;
      label: string;
      signature: { label: string };
    };
    const sent = vsdc.bodies(SAVE_SALES_PATH).at(-1)!;

    expect(sent).toMatchObject({
      salesTyCd: 'P',
      rcptTyCd: 'S',
      invcNo: invoice.invcNo,
      stockRlsDt: null,
      totAmt: 2000,
    });
    expect(invoice).toMatchObject({ label: 'PS', status: 'APPROVED', signature: { label: 'PS' } });
    expect(response.body.receiptText).toContain('PROFORMA');
    expect(response.body.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    expect(response.body.receiptText).not.toContain('Signature:');
    const list = await request(app)
      .get('/api/v1/proformas?page=1&pageSize=10')
      .set(setup.admin.auth)
      .expect(200);
    expect(list.body.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: invoice.id, label: 'PS' })]),
    );
    const detail = await request(app)
      .get(`/api/v1/proformas/${invoice.id}`)
      .set(setup.admin.auth)
      .expect(200);
    expect(detail.body).toMatchObject({ id: invoice.id, proformaStatus: 'OPEN' });
    const [meta, paymentCount, stockCount] = await Promise.all([
      prisma.proformaMeta.findUniqueOrThrow({ where: { invoiceId: invoice.id } }),
      prisma.invoicePayment.count({ where: { invoiceId: invoice.id } }),
      prisma.stockMovement.count({ where: { sourceId: invoice.id } }),
    ]);
    expect(meta).toMatchObject({
      status: 'OPEN',
      validUntil: new Date(`${addDaysIso(toKigaliIsoDate(), 30)}T00:00:00.000Z`),
    });
    expect(paymentCount).toBe(0);
    expect(stockCount).toBe(0);

    const pdf = await request(app)
      .get(`/api/v1/proformas/${invoice.id}/pdf`)
      .set(setup.admin.auth)
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect(pdf.headers['content-disposition']).toContain(`proforma-${invoice.invcNo}.pdf`);
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('requires confirmation for changed prices, then creates a fresh NS with payment and stock posting', async () => {
    const item = await createSaleItem(setup.company.id, {
      name: 'Repriced item',
      defaultPrice: '1000',
    });
    const original = await create({
      lines: [{ itemId: item.id, qty: '1' }],
      validUntil: addDaysIso(toKigaliIsoDate(), 30),
    }).expect(201);
    const proformaId = original.body.invoice.id as string;
    await stockIn(setup, [{ itemId: item.id, qty: 2 }]);
    await prisma.item.update({ where: { id: item.id }, data: { defaultPrice: '1200' } });

    const key = randomUUID();
    const body = { payments: [{ methodCd: '01', amount: '1200' }] };
    const changed = await request(app)
      .post(`/api/v1/proformas/${proformaId}/convert`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(409);
    expect(changed.body.error).toMatchObject({ code: 'PROFORMA_PRICE_CHANGES' });
    expect(changed.body.error.details.priceChanges).toEqual([
      expect.objectContaining({
        previousUnitPrice: '1000.00',
        currentUnitPrice: '1200.00',
        previousTotal: '1000.00',
        currentTotal: '1200.00',
      }),
    ]);

    const converted = await request(app)
      .post(`/api/v1/proformas/${proformaId}/convert?confirmPriceChanges=true`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(201);
    expect(converted.body.invoice).toMatchObject({ label: 'NS', status: 'APPROVED' });
    expect(converted.body.invoice.invcNo).toBeGreaterThan(original.body.invoice.invcNo);
    expect(vsdc.bodies(SAVE_SALES_PATH).at(-1)).toMatchObject({
      salesTyCd: 'N',
      rcptTyCd: 'S',
      totAmt: 1200,
    });
    expect(
      await prisma.proformaMeta.findUniqueOrThrow({ where: { invoiceId: proformaId } }),
    ).toMatchObject({
      status: 'CONVERTED',
      convertedInvoiceId: converted.body.invoice.id,
    });
    expect(
      await prisma.stockMovement.count({
        where: { sourceType: 'SALE', sourceId: converted.body.invoice.id },
      }),
    ).toBe(1);
    expect(
      await prisma.invoicePayment.count({ where: { invoiceId: converted.body.invoice.id } }),
    ).toBe(1);
  });

  it('emails the signed A4 PDF and expires open proformas by Kigali date', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Email quotation item' });
    const response = await create({
      lines: [{ itemId: item.id, qty: '1' }],
      validUntil: toKigaliIsoDate(),
    }).expect(201);
    const invoiceId = response.body.invoice.id as string;
    const before = testOutbox.length;

    await request(app)
      .post(`/api/v1/proformas/${invoiceId}/email`)
      .set(setup.admin.auth)
      .send({ to: 'customer@example.com' })
      .expect(200);
    expect(testOutbox).toHaveLength(before + 1);
    expect(testOutbox.at(-1)?.attachments?.[0]).toMatchObject({
      filename: `proforma-${response.body.invoice.invcNo}.pdf`,
      contentType: 'application/pdf',
    });
    expect(testOutbox.at(-1)?.attachments?.[0]?.content.subarray(0, 4).toString()).toBe('%PDF');

    const future = new Date(`${addDaysIso(toKigaliIsoDate(), 2)}T00:00:00.000Z`);
    expect(await expireOpenProformas(prisma, future)).toBe(1);
    expect(await prisma.proformaMeta.findUniqueOrThrow({ where: { invoiceId } })).toMatchObject({
      status: 'EXPIRED',
    });
    expect(
      await prisma.auditLog.findFirst({
        where: { entity: 'ProformaMeta', entityId: invoiceId, reason: null },
      }),
    ).not.toBeNull();
    await request(app)
      .post(`/api/v1/proformas/${invoiceId}/convert`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ payments: [{ methodCd: '01', amount: '1000' }] })
      .expect(409);
  });

  it('lays out the A4 proforma with the PROFORMA title, the not-official text and no signature lines', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'A4 layout item' });
    const created = await create({
      lines: [{ itemId: item.id, qty: '2' }],
      validUntil: addDaysIso(toKigaliIsoDate(), 7),
    }).expect(201);
    const id = created.body.invoice.id as string;
    const signature = await prisma.invoiceSignature.findUniqueOrThrow({ where: { invoiceId: id } });
    expect(signature.label).toBe('PS');
    const { input } = await invoiceTemplate(id, { companyId: setup.company.id, branchIds: [setup.hq.id] });
    expect(input.label).toBe('PS');
    const html = await renderInvoiceHtml(input, { format: 'A4' });
    expect(html).toContain('PROFORMA');
    expect(html).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    expect(html).not.toContain('Receipt Signature');
  });

  it('reopens the proforma when the VSDC refuses the converted sale, so it can be converted again', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Refused conversion item', defaultPrice: '500' });
    const created = await create({
      lines: [{ itemId: item.id, qty: '1' }],
      validUntil: addDaysIso(toKigaliIsoDate(), 7),
    }).expect(201);
    const proformaId = created.body.invoice.id as string;
    await stockIn(setup, [{ itemId: item.id, qty: 1 }]);

    vsdc.reply(SAVE_SALES_PATH, () => vsdcOk(null, '910'));
    const refused = await request(app)
      .post(`/api/v1/proformas/${proformaId}/convert`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ payments: [{ methodCd: '01', amount: '500' }] });
    vsdc.reply(SAVE_SALES_PATH, signing());
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.proformaMeta.findUniqueOrThrow({ where: { invoiceId: proformaId } })).toMatchObject({
      status: 'OPEN',
      convertedInvoiceId: null,
    });
    expect(await prisma.stockMovement.count({ where: { sourceType: 'SALE', sourceId: { not: proformaId }, lines: { some: { itemId: item.id } } } })).toBe(0);

    const converted = await request(app)
      .post(`/api/v1/proformas/${proformaId}/convert`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ payments: [{ methodCd: '01', amount: '500' }] })
      .expect(201);
    expect(converted.body.invoice).toMatchObject({ label: 'NS', status: 'APPROVED' });
    await request(app)
      .post(`/api/v1/proformas/${proformaId}/convert`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ payments: [{ methodCd: '01', amount: '500' }] })
      .expect(409);
  });

  it('keeps proformas inside their company', async () => {
    const item = await createSaleItem(setup.company.id, { name: 'Isolated item' });
    const created = await create({
      lines: [{ itemId: item.id, qty: '1' }],
      validUntil: addDaysIso(toKigaliIsoDate(), 7),
    }).expect(201);
    const other = await createCompanyWithDevice(vsdc.url, 'OTHER PROFORMA LTD');
    await request(app).get(`/api/v1/proformas/${created.body.invoice.id}`).set(other.admin.auth).expect(404);
    const list = await request(app).get('/api/v1/proformas').set(other.admin.auth).expect(200);
    expect(list.body.total).toBe(0);
  });
});
