import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import { openInvoices, totalOpenBalance } from '../sales/ar.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let counter = 0;
let item: Awaited<ReturnType<typeof createSaleItem>>;

const sign = () => (_body: Record<string, unknown>) => {
  counter += 1;
  return vsdcOk({
    rcptNo: counter,
    intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
    rcptSign: 'TQZMKL57AGBMSTPO',
    totRcptNo: counter,
    vsdcRcptPbctDate: '20260709120305',
    sdcId: 'SDC010000005',
    mrcNo: 'WIS01006230',
  });
};

const customer = (overrides: Record<string, unknown> = {}) =>
  prisma.customer.create({
    data: {
      companyId: setup.company.id,
      custNo: String(Math.floor(Math.random() * 1e9)).padStart(9, '0'),
      name: 'Wholesale Buyer Ltd',
      paymentTermDays: 30,
      // CMSR-40: a credit limit of 0 means no credit, so these customers get a generous one.
      creditLimit: '10000000',
      ...overrides,
    },
  });

const api = {
  create: (body: Record<string, unknown>, auth = setup.admin.auth) => request(app).post('/api/v1/sales-orders').set(auth).send(body),
  get: (id: string, auth = setup.admin.auth) => request(app).get(`/api/v1/sales-orders/${id}`).set(auth),
  confirm: (id: string) => request(app).post(`/api/v1/sales-orders/${id}/confirm`).set(setup.admin.auth),
  invoice: (id: string, body: Record<string, unknown>, key: string = randomUUID()) =>
    request(app).post(`/api/v1/sales-orders/${id}/invoice`).set(setup.admin.auth).set('Idempotency-Key', key).send(body),
  sale: (body: Record<string, unknown>) =>
    request(app).post('/api/v1/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send(body),
};

/** A confirmed order of `qty` units (price 10 000 each, VAT inclusive) for a customer. */
async function confirmedOrder(customerId: string, qty = 3) {
  const created = await api.create({ customerId, lines: [{ itemId: item.id, qty }], notes: 'Deliver Monday' }).expect(201);
  await api.confirm(created.body.id).expect(200);
  return created.body.id as string;
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'WHOLESALE LTD');
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' },
  });
  item = await createSaleItem(setup.company.id, { name: 'Sugar 50kg', defaultPrice: '10000' });
  await stockIn(setup, [{ itemId: item.id, qty: 500 }]);
});
beforeEach(() => {
  counter = 0;
  vsdc.reply(SAVE_SALES_PATH, sign());
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster']) vsdc.reply(path, () => vsdcOk(null));
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});

describe('sales orders (CMSR-55)', () => {
  it('walks DRAFT → CONFIRMED → INVOICED and becomes a signed NS invoice', async () => {
    const buyer = await customer();
    const created = await api.create({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 3 }], notes: 'Deliver Monday' }).expect(201);
    expect(created.body).toMatchObject({ status: 'DRAFT', customerName: 'Wholesale Buyer Ltd', notes: 'Deliver Monday', estimatedTotal: '30000.00', invoiceId: null });
    expect(created.body.lines).toEqual([expect.objectContaining({ lineNo: 1, qty: '3.000', unitPrice: '10000.00' })]);

    // A draft cannot be invoiced yet.
    await api.invoice(created.body.id, { payments: [{ methodCd: '01', amount: '30000' }] }).expect(409);
    await api.confirm(created.body.id).expect(200);

    const stockBefore = await prisma.stockBalance.aggregate({ where: { itemId: item.id }, _sum: { qty: true } });
    const invoiced = await api.invoice(created.body.id, { payments: [{ methodCd: '01', amount: '30000' }] }).expect(201);
    expect(invoiced.body.invoice).toMatchObject({ label: 'NS', status: 'APPROVED', customerId: buyer.id, openBalance: '0.00', dueDate: null });
    expect(invoiced.body.order).toMatchObject({ status: 'INVOICED', invoiceId: invoiced.body.invoice.id, invoiceNo: invoiced.body.invoice.invcNo });
    expect(vsdc.bodies(SAVE_SALES_PATH).at(-1)).toMatchObject({ salesTyCd: 'N', rcptTyCd: 'S', pmtTyCd: '01', totAmt: 30000 });

    // Stock is released only now, by the sale (orders reserve nothing).
    const stockAfter = await prisma.stockBalance.aggregate({ where: { itemId: item.id }, _sum: { qty: true } });
    expect(Number(stockBefore._sum.qty) - Number(stockAfter._sum.qty)).toBe(3);

    // An invoiced order cannot be edited, cancelled or invoiced again.
    await api.invoice(created.body.id, { payments: [{ methodCd: '01', amount: '30000' }] }).expect(409);
    await request(app).post(`/api/v1/sales-orders/${created.body.id}/cancel`).set(setup.admin.auth).expect(409);
    await request(app)
      .put(`/api/v1/sales-orders/${created.body.id}`)
      .set(setup.admin.auth)
      .send({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }] })
      .expect(409);
  });

  it('numbers orders per branch without gaps and lists them with filters', async () => {
    const buyer = await customer({ name: 'Numbering Customer' });
    const first = await api.create({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(201);
    const second = await api.create({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(201);
    expect(second.body.soNo).toBe(first.body.soNo + 1);
    await api.confirm(second.body.id).expect(200);
    const list = await request(app).get('/api/v1/sales-orders?status=CONFIRMED&q=Numbering').set(setup.admin.auth).expect(200);
    expect(list.body.data.map((order: { id: string }) => order.id)).toEqual([second.body.id]);
    expect(list.body.total).toBe(1);
  });

  it('edits and cancels a draft, and refuses to edit a confirmed order', async () => {
    const buyer = await customer();
    const created = await api.create({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(201);
    const updated = await request(app)
      .put(`/api/v1/sales-orders/${created.body.id}`)
      .set(setup.admin.auth)
      .send({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 4 }], notes: 'Bigger order' })
      .expect(200);
    expect(updated.body).toMatchObject({ notes: 'Bigger order', estimatedTotal: '40000.00' });
    await api.confirm(created.body.id).expect(200);
    await request(app).put(`/api/v1/sales-orders/${created.body.id}`).set(setup.admin.auth).send({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(409);
    const cancelled = await request(app).post(`/api/v1/sales-orders/${created.body.id}/cancel`).set(setup.admin.auth).expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    await api.invoice(created.body.id, { payments: [{ methodCd: '01', amount: '10000' }] }).expect(409);
    const actions = await prisma.auditLog.findMany({ where: { entity: 'SalesOrder', entityId: created.body.id }, orderBy: { id: 'asc' } });
    expect(actions.map((log) => log.action)).toEqual(['CREATE', 'UPDATE', 'UPDATE', 'CANCEL']);
  });

  it('puts an order back to CONFIRMED when the VSDC refuses the invoice', async () => {
    const buyer = await customer();
    const id = await confirmedOrder(buyer.id, 1);
    vsdc.reply(SAVE_SALES_PATH, () => vsdcOk(null, '900'));
    await api.invoice(id, { payments: [{ methodCd: '01', amount: '10000' }] });
    const order = await api.get(id).expect(200);
    expect(order.body).toMatchObject({ status: 'CONFIRMED', invoiceId: null });
    // ... and it can be invoiced again once the VSDC answers.
    vsdc.reply(SAVE_SALES_PATH, sign());
    await api.invoice(id, { payments: [{ methodCd: '01', amount: '10000' }] }).expect(201);
  });

  it('validates the customer, lines and permissions; another company sees 404', async () => {
    await api.create({ lines: [{ itemId: item.id, qty: 1 }] }).expect(400);
    await api.create({ customerId: randomUUID(), lines: [{ itemId: item.id, qty: 1 }] }).expect(404);
    const inactive = await customer({ active: false });
    await api.create({ customerId: inactive.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(422);

    const buyer = await customer();
    const created = await api.create({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }] }).expect(201);
    const stranger = await createTestCompany('OTHER CO');
    await api.get(created.body.id, stranger.admin.auth).expect(404);

    // The Auditor reads but never writes.
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await api.get(created.body.id, auditor.auth).expect(200);
    await api.create({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }] }, auditor.auth).expect(403);
  });
});

describe('credit sales (CMSR-55, pmtTyCd 02)', () => {
  it('records the unpaid part as an open receivable with a due date from the payment terms', async () => {
    const buyer = await customer({ paymentTermDays: 30 });
    const id = await confirmedOrder(buyer.id, 3);
    const invoiced = await api
      .invoice(id, { payments: [{ methodCd: '01', amount: '10000' }, { methodCd: '02', amount: '20000' }] })
      .expect(201);
    const invoice = invoiced.body.invoice;
    expect(invoice).toMatchObject({ openBalance: '20000.00', paymentTypeCd: '03' });
    expect(invoice.payments).toEqual(
      expect.arrayContaining([expect.objectContaining({ methodCd: '01', amount: '10000.00' }), expect.objectContaining({ methodCd: '02', amount: '20000.00' })]),
    );
    const salesDay = new Date(`${invoice.salesDate}T00:00:00Z`);
    expect(invoice.dueDate).toBe(new Date(salesDay.getTime() + 30 * 86_400_000).toISOString().slice(0, 10));
    expect(vsdc.bodies(SAVE_SALES_PATH).at(-1)).toMatchObject({ pmtTyCd: '03', totAmt: 30000 });

    // The receivable is what the AR helper (credit limit, receipts, ageing) reads.
    const open = await openInvoices(buyer.id, { companyId: setup.company.id });
    expect(open).toEqual([expect.objectContaining({ invoiceId: invoice.id, openBalance: '20000.00', totAmt: '30000.00', overdue: false })]);
    expect(await totalOpenBalance(buyer.id, { companyId: setup.company.id })).toBe('20000.00');
  });

  it('a sale fully on credit is pmtTyCd 02 and due at the terms; zero terms are due the same day', async () => {
    const net60 = await customer({ paymentTermDays: 60 });
    const full = await api.sale({ customerId: net60.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '02', amount: '10000' }] }).expect(201);
    expect(full.body.invoice).toMatchObject({ openBalance: '10000.00', paymentTypeCd: '02' });
    const days = (new Date(`${full.body.invoice.dueDate}T00:00:00Z`).getTime() - new Date(`${full.body.invoice.salesDate}T00:00:00Z`).getTime()) / 86_400_000;
    expect(days).toBe(60);
    expect(vsdc.bodies(SAVE_SALES_PATH).at(-1)).toMatchObject({ pmtTyCd: '02' });

    const cod = await customer({ paymentTermDays: 0 });
    const same = await api.sale({ customerId: cod.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '02', amount: '10000' }] }).expect(201);
    expect(same.body.invoice.dueDate).toBe(same.body.invoice.salesDate);
  });

  it('rejects credit for a walk-in customer and a credit amount above the total', async () => {
    const walkIn = await api.sale({ lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '02', amount: '10000' }] }).expect(422);
    expect(walkIn.body.error.code).toBe('CREDIT_CUSTOMER_REQUIRED');
    // Even with a name and TIN typed on the till: credit needs a registered customer.
    await api.sale({ custName: 'Walk In', lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '02', amount: '10000' }] }).expect(422);
    const buyer = await customer();
    const tooHigh = await api.sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '02', amount: '12000' }] }).expect(422);
    expect(tooHigh.body.error.code).toBe('PAYMENT_TOO_HIGH');
  });

  it('keeps a paid sale free of any receivable and lists credit invoices with the filters', async () => {
    const buyer = await customer({ name: 'Filter Customer' });
    const cash = await api.sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '10000' }] }).expect(201);
    expect(cash.body.invoice).toMatchObject({ openBalance: '0.00', dueDate: null });
    const credit = await api.sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 2 }], payments: [{ methodCd: '02', amount: '20000' }] }).expect(201);

    const all = await request(app).get(`/api/v1/sales/invoices?customerId=${buyer.id}`).set(setup.admin.auth).expect(200);
    expect(all.body.total).toBe(2);
    const creditOnly = await request(app).get(`/api/v1/sales/invoices?customerId=${buyer.id}&creditOnly=true`).set(setup.admin.auth).expect(200);
    expect(creditOnly.body.data.map((row: { id: string }) => row.id)).toEqual([credit.body.invoice.id]);
    expect(creditOnly.body.total).toBe(1);
    // The list answers with the invoice DTO the back office reads, not raw database rows.
    expect(creditOnly.body.data[0]).toMatchObject({ label: 'NS', totals: { totAmt: '20000.00' }, openBalance: '20000.00', issuedBy: expect.any(String) });
    const owing = await request(app).get(`/api/v1/sales/invoices?customerId=${buyer.id}&openBalance=true`).set(setup.admin.auth).expect(200);
    expect(owing.body.data).toHaveLength(1);
  });

  it('cancels the receivable of a credit sale when it is refunded (NR)', async () => {
    const buyer = await customer();
    const credit = await api.sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 2 }], payments: [{ methodCd: '02', amount: '20000' }] }).expect(201);
    const refund = await request(app)
      .post(`/api/v1/sales/invoices/${credit.body.invoice.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({
        // The refund API names the item in `lineId` (see refund.test.ts).
        lines: [{ lineId: item.id, qty: 1 }],
        refundReasonCd: '01',
        justification: 'Damaged bags',
        recipientName: 'Wholesale Buyer Ltd',
        payments: [{ methodCd: '01', amount: 10000 }],
      });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);
    const after = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: credit.body.invoice.id } });
    expect(after.openBalance.toFixed(2)).toBe('10000.00');
  });

  it('never lets a training or proforma document carry credit', async () => {
    const buyer = await customer();
    const training = await request(app)
      .post('/api/v1/sales/training/invoices')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '02', amount: '10000' }] });
    expect([403, 404, 422]).toContain(training.status);
    if (training.status === 422) expect(training.body.error.code).toBe('CREDIT_NOT_ALLOWED');
  });
});

describe('the immutability lock with openBalance (CMSR-56 + CMSR-55)', () => {
  it('lets openBalance change on an approved invoice but nothing fiscal', async () => {
    const buyer = await customer();
    const credit = await api.sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '02', amount: '10000' }] }).expect(201);
    const id = credit.body.invoice.id as string;
    await prisma.salesInvoice.update({ where: { id }, data: { openBalance: '4000' } });
    expect((await prisma.salesInvoice.findUniqueOrThrow({ where: { id } })).openBalance.toFixed(2)).toBe('4000.00');
    await expect(prisma.salesInvoice.update({ where: { id }, data: { dueDate: new Date('2030-01-01') } })).rejects.toThrow(/cannot be modified/);
    await expect(prisma.salesInvoice.update({ where: { id }, data: { custName: 'Someone else' } })).rejects.toThrow(/cannot be modified/);
    await expect(prisma.salesInvoice.update({ where: { id }, data: { openBalance: '-1' } })).rejects.toThrow();
  });
});
