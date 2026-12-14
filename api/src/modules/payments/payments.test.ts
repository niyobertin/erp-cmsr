import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
let counter = 0;
let cashier: Awaited<ReturnType<typeof createTestUser>>;


const sign = () => () => {
  counter += 1;
  return vsdcOk({ rcptNo: counter, intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: counter, vsdcRcptPbctDate: '20260709120305', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
};
function customerFactory() {
  return (overrides: Record<string, unknown> = {}) =>
    prisma.customer.create({ data: { companyId: setup.company.id, custNo: String(Math.floor(Math.random() * 1e9)).padStart(9, '0'), name: 'Paying Customer', paymentTermDays: 30, creditLimit: '10000000', ...overrides } });
}
const customer = (overrides: Record<string, unknown> = {}) => customerFactory()(overrides);
const supplier = () => prisma.supplier.create({ data: { companyId: setup.company.id, name: 'Sugar Supplier Ltd' } });

const creditSale = (customerId: string, qty: number) =>
  request(app)
    .post('/api/v1/sales/invoices')
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ customerId, lines: [{ itemId: item.id, qty }], payments: [{ methodCd: '02', amount: String(qty * 10000) }] });
const pay = (body: Record<string, unknown>, auth = setup.admin.auth, key: string = randomUUID()) =>
  request(app).post('/api/v1/payments').set(auth).set('Idempotency-Key', key).send({ methodCd: '01', ...body });
const openBalance = async (id: string) => (await prisma.salesInvoice.findUniqueOrThrow({ where: { id } })).openBalance.toFixed(2);

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'PAYMENTS LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Flour 50kg', defaultPrice: '10000' });
  await stockIn(setup, [{ itemId: item.id, qty: 1000 }]);
  cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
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

describe('customer receipts (CMSR-70)', () => {
  it('reduces exactly the invoice it is allocated to, numbers the receipt and shows on the statement', async () => {
    const who = await customer();
    const first = (await creditSale(who.id, 3).expect(201)).body.invoice;
    const second = (await creditSale(who.id, 2).expect(201)).body.invoice;

    const res = await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '20000', reference: 'MoMo 8841', allocations: [{ documentId: first.id, amount: '20000' }] }).expect(201);
    expect(res.body).toMatchObject({ paymentNo: expect.any(Number), partyName: 'Paying Customer', amount: '20000.00', unallocated: '0.00', reference: 'MoMo 8841', createdBy: expect.any(String) });
    expect(res.body.allocations).toEqual([{ documentId: first.id, reference: `NS ${first.invcNo}`, amount: '20000.00' }]);
    expect(await openBalance(first.id)).toBe('10000.00');
    expect(await openBalance(second.id)).toBe('20000.00'); // untouched

    const next = await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '10000', allocations: [{ documentId: first.id, amount: '10000' }] }).expect(201);
    expect(next.body.paymentNo).toBe(res.body.paymentNo + 1);
    expect(await openBalance(first.id)).toBe('0.00');

    // GET /payments/:id and the party filter.
    expect((await request(app).get(`/api/v1/payments/${res.body.id}`).set(setup.admin.auth).expect(200)).body.id).toBe(res.body.id);
    const list = await request(app).get(`/api/v1/payments?partyType=CUSTOMER&partyId=${who.id}`).set(setup.admin.auth).expect(200);
    expect(list.body.total).toBe(2);
    expect(list.body.data[0].paymentNo).toBeGreaterThan(list.body.data[1].paymentNo);

    // The statement shows the payments, and agrees with what is still owed.
    const statement = await request(app).get(`/api/v1/customers/${who.id}/statement`).set(setup.admin.auth).expect(200);
    expect(statement.body.lines.map((l: { kind: string; debit: string; credit: string; balance: string }) => [l.kind, l.debit, l.credit, l.balance])).toEqual([
      ['INVOICE', '30000.00', '0.00', '30000.00'],
      ['INVOICE', '20000.00', '0.00', '50000.00'],
      ['PAYMENT', '0.00', '20000.00', '30000.00'],
      ['PAYMENT', '0.00', '10000.00', '20000.00'],
    ]);
    expect(statement.body.closingBalance).toBe('20000.00');
    const credit = await request(app).get(`/api/v1/customers/${who.id}/credit`).set(setup.admin.auth).expect(200);
    expect(credit.body.outstanding).toBe('20000.00');
  });

  it('keeps what is not allocated as customer credit', async () => {
    const who = await customer();
    const inv = (await creditSale(who.id, 1).expect(201)).body.invoice;
    const res = await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '50000', allocations: [{ documentId: inv.id, amount: '10000' }] }).expect(201);
    expect(res.body).toMatchObject({ amount: '50000.00', unallocated: '40000.00' });
    expect(await openBalance(inv.id)).toBe('0.00');
    expect((await prisma.partyCredit.findFirstOrThrow({ where: { partyId: who.id } })).balance.toFixed(2)).toBe('40000.00');
    // A payment with no allocation at all is all credit, and credits add up.
    await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '5000' }).expect(201);
    const docs = await request(app).get(`/api/v1/payments/open-documents?partyType=CUSTOMER&partyId=${who.id}`).set(setup.admin.auth).expect(200);
    expect(docs.body).toMatchObject({ partyName: 'Paying Customer', documents: [], credit: '45000.00' });
    // The statement shows the overpayment as a negative balance: we owe the customer.
    const statement = await request(app).get(`/api/v1/customers/${who.id}/statement`).set(setup.admin.auth).expect(200);
    expect(statement.body.closingBalance).toBe('-45000.00');
  });

  it('lists the open documents, oldest first, for the allocation screen', async () => {
    const who = await customer();
    const a = (await creditSale(who.id, 1).expect(201)).body.invoice;
    const b = (await creditSale(who.id, 2).expect(201)).body.invoice;
    await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '4000', allocations: [{ documentId: a.id, amount: '4000' }] }).expect(201);
    const docs = await request(app).get(`/api/v1/payments/open-documents?partyType=CUSTOMER&partyId=${who.id}`).set(setup.admin.auth).expect(200);
    expect(docs.body.documents.map((d: { reference: string; openBalance: string; total: string }) => [d.reference, d.openBalance, d.total])).toEqual([
      [`NS ${a.invcNo}`, '6000.00', '10000.00'],
      [`NS ${b.invcNo}`, '20000.00', '20000.00'],
    ]);
  });

  it('refuses an allocation above the open balance, allocations above the payment, duplicates and foreign documents', async () => {
    const who = await customer();
    const inv = (await creditSale(who.id, 1).expect(201)).body.invoice;
    const over = await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '50000', allocations: [{ documentId: inv.id, amount: '10000.01' }] }).expect(422);
    expect(over.body.error).toMatchObject({ code: 'ALLOCATION_EXCEEDS_BALANCE', details: { documentId: inv.id, openBalance: '10000.00', allocation: '10000.01' } });
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '5000', allocations: [{ documentId: inv.id, amount: '6000' }] }).expect(422)).body.error.code).toBe('ALLOCATIONS_EXCEED_PAYMENT');
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '10000', allocations: [{ documentId: inv.id, amount: '5000' }, { documentId: inv.id, amount: '5000' }] }).expect(422)).body.error.code).toBe('ALLOCATION_DUPLICATE');
    // An invoice of another customer is not found, and nothing was written by any refusal.
    const other = await customer();
    expect((await pay({ partyType: 'CUSTOMER', partyId: other.id, amount: '1000', allocations: [{ documentId: inv.id, amount: '1000' }] }).expect(404)).body.error.code).toBe('DOCUMENT_NOT_FOUND');
    expect(await openBalance(inv.id)).toBe('10000.00');
    expect(await prisma.partyPayment.count({ where: { partyId: who.id } })).toBe(0);
  });

  it('validates the method, the bank account and the party', async () => {
    const who = await customer();
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100', methodCd: '02' }).expect(422)).body.error.code).toBe('PAYMENT_METHOD_INVALID');
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100', methodCd: '99' }).expect(422)).body.error.details.field).toBe('methodCd');
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100', bankAccountId: randomUUID() }).expect(404)).body.error.code).toBe('BANK_ACCOUNT_NOT_FOUND');
    expect((await pay({ partyType: 'CUSTOMER', partyId: randomUUID(), amount: '100' }).expect(404)).body.error.code).toBe('CUSTOMER_NOT_FOUND');
    await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '0' }).expect(400);
    await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '10.123' }).expect(400);
    const stranger = await createTestCompany('OTHER PAY CO');
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100' }, stranger.admin.auth).expect(404)).body.error.code).toBe('CUSTOMER_NOT_FOUND');
  });

  it('returns the stored result for the same Idempotency-Key and never pays twice', async () => {
    const who = await customer();
    const inv = (await creditSale(who.id, 2).expect(201)).body.invoice;
    const key = randomUUID();
    const body = { partyType: 'CUSTOMER', partyId: who.id, amount: '8000', allocations: [{ documentId: inv.id, amount: '8000' }] };
    const first = await pay(body, setup.admin.auth, key).expect(201);
    const again = await pay(body, setup.admin.auth, key).expect(201);
    expect(again.body.id).toBe(first.body.id);
    expect(await openBalance(inv.id)).toBe('12000.00');
    expect(await prisma.partyPayment.count({ where: { partyId: who.id } })).toBe(1);
    await pay({ ...body, amount: '9000' }, setup.admin.auth, key).expect(409);
  });

  it('two payments racing for the same balance: exactly one wins', async () => {
    const who = await customer();
    const inv = (await creditSale(who.id, 1).expect(201)).body.invoice;
    const attempt = () => pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '10000', allocations: [{ documentId: inv.id, amount: '10000' }] });
    const results = await Promise.all([attempt(), attempt()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    expect(await openBalance(inv.id)).toBe('0.00');
  });

  it('is audited, never edited or deleted, and prints a non-fiscal payment receipt', async () => {
    const who = await customer();
    const inv = (await creditSale(who.id, 1).expect(201)).body.invoice;
    const res = await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '10000', allocations: [{ documentId: inv.id, amount: '10000' }] }).expect(201);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'PartyPayment', entityId: res.body.id, action: 'CREATE' } });
    expect(log).toMatchObject({ userId: setup.admin.user.id });
    expect(log.after).toMatchObject({ amount: '10000.00', allocated: '10000.00', unallocated: '0.00' });
    await expect(prisma.partyPayment.update({ where: { id: res.body.id }, data: { reference: 'edited' } })).rejects.toThrow(/cannot be edited or deleted/);
    await expect(prisma.partyPayment.delete({ where: { id: res.body.id } })).rejects.toThrow(/cannot be edited or deleted/);

    const pdf = await request(app).get(`/api/v1/payments/${res.body.id}/receipt.pdf`).set(setup.admin.auth).buffer().parse((r, done) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect(await prisma.auditLog.count({ where: { entity: 'PartyPayment', entityId: res.body.id, action: 'EXPORT' } })).toBe(1);
  });
});

describe('supplier payments (CMSR-70)', () => {
  const creditPurchase = (supplierId: string, total: string) =>
    prisma.purchase.create({ data: { companyId: setup.company.id, branchId: setup.hq.id, purchaseNo: String(Math.floor(Math.random() * 1e9)), supplierName: 'Sugar Supplier Ltd', totalAmount: total, openBalance: total, purchasedAt: new Date(), supplierId, paymentTypeCd: '02' } });

  it('reduces the open balance of a credit purchase and keeps an advance for the rest', async () => {
    const stockKeeper = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id] });
    const sup = await supplier();
    const purchase = await creditPurchase(sup.id, '100000.00');
    const res = await pay({ partyType: 'SUPPLIER', partyId: sup.id, amount: '40000', methodCd: '06', allocations: [{ documentId: purchase.id, amount: '40000' }] }, stockKeeper.auth).expect(201);
    expect(res.body).toMatchObject({ partyType: 'SUPPLIER', partyName: 'Sugar Supplier Ltd', unallocated: '0.00' });
    expect((await prisma.purchase.findUniqueOrThrow({ where: { id: purchase.id } })).openBalance.toFixed(2)).toBe('60000.00');

    const over = await pay({ partyType: 'SUPPLIER', partyId: sup.id, amount: '70000', allocations: [{ documentId: purchase.id, amount: '60000.01' }] }, stockKeeper.auth).expect(422);
    expect(over.body.error.code).toBe('ALLOCATION_EXCEEDS_BALANCE');

    const advance = await pay({ partyType: 'SUPPLIER', partyId: sup.id, amount: '70000', allocations: [{ documentId: purchase.id, amount: '60000' }] }, stockKeeper.auth).expect(201);
    expect(advance.body.unallocated).toBe('10000.00');
    expect((await prisma.partyCredit.findFirstOrThrow({ where: { partyType: 'SUPPLIER', partyId: sup.id } })).balance.toFixed(2)).toBe('10000.00');
    const docs = await request(app).get(`/api/v1/payments/open-documents?partyType=SUPPLIER&partyId=${sup.id}`).set(stockKeeper.auth).expect(200);
    expect(docs.body).toMatchObject({ documents: [], credit: '10000.00' });
    // No receipt is printed for money we paid out.
    expect((await request(app).get(`/api/v1/payments/${advance.body.id}/receipt.pdf`).set(stockKeeper.auth).expect(422)).body.error.code).toBe('RECEIPT_NOT_AVAILABLE');
  });

  it('a credit purchase created through the purchases module carries its open balance', async () => {
    const sup = await supplier();
    const purchase = await creditPurchase(sup.id, '5000.00');
    expect(purchase.openBalance.toFixed(2)).toBe('5000.00');
    await expect(prisma.purchase.update({ where: { id: purchase.id }, data: { openBalance: '-1' } })).rejects.toThrow();
  });
});

describe('who may record payments (CMSR-70)', () => {
  it('customers need sales.create, suppliers purchases.manage; others are refused', async () => {
    const who = await customer();
    const sup = await supplier();
    const stockKeeper = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id, branchIds: [setup.hq.id] });
    const accountant = await createTestUser({ roleId: setup.roles.Accountant, companyId: setup.company.id, branchIds: [setup.hq.id] });
    expect((await pay({ partyType: 'SUPPLIER', partyId: sup.id, amount: '100' }, cashier.auth).expect(403)).body.error.code).toBe('PAYMENT_NOT_ALLOWED');
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100' }, stockKeeper.auth).expect(403)).body.error.code).toBe('PAYMENT_NOT_ALLOWED');
    await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100' }, accountant.auth).expect(403);
    await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100' }, cashier.auth).expect(201);
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/payments').set(auditor.auth).expect(200);
    await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100' }, auditor.auth).expect(403);
  });
});

describe('bank accounts (CMSR-70)', () => {
  it('creates, edits and deactivates a bank account (never deletes), and payments can name it', async () => {
    const created = await request(app).post('/api/v1/bank-accounts').set(setup.admin.auth).send({ name: 'BK Main', bankName: 'Bank of Kigali', accountId: '1110' }).expect(201);
    expect(created.body).toMatchObject({ name: 'BK Main', bankName: 'Bank of Kigali', accountId: '1110', active: true });
    expect((await request(app).post('/api/v1/bank-accounts').set(setup.admin.auth).send({ name: 'BK Main', bankName: 'X', accountId: '1' }).expect(409)).body.error.code).toBe('BANK_ACCOUNT_NAME_TAKEN');
    await request(app).put(`/api/v1/bank-accounts/${created.body.id}`).set(setup.admin.auth).send({ name: 'BK Main', bankName: 'Bank of Kigali Ltd', accountId: '1111' }).expect(200);
    await request(app).post('/api/v1/bank-accounts').set(setup.admin.auth).send({ name: '', bankName: 'X', accountId: '1' }).expect(400);

    const who = await customer();
    const paid = await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '2500', methodCd: '04', bankAccountId: created.body.id }).expect(201);
    expect(paid.body).toMatchObject({ bankAccountId: created.body.id, bankAccountName: 'BK Main' });

    await request(app).patch(`/api/v1/bank-accounts/${created.body.id}/active`).set(setup.admin.auth).send({ active: false }).expect(200);
    expect((await pay({ partyType: 'CUSTOMER', partyId: who.id, amount: '100', bankAccountId: created.body.id }).expect(404)).body.error.code).toBe('BANK_ACCOUNT_NOT_FOUND');
    const active = await request(app).get('/api/v1/bank-accounts').set(setup.admin.auth).expect(200);
    expect(active.body.data.some((b: { id: string }) => b.id === created.body.id)).toBe(false);
    const all = await request(app).get('/api/v1/bank-accounts?includeInactive=true').set(setup.admin.auth).expect(200);
    expect(all.body.data.some((b: { id: string }) => b.id === created.body.id)).toBe(true);
    const logs = await prisma.auditLog.findMany({ where: { entity: 'BankAccount', entityId: created.body.id }, orderBy: { id: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['CREATE', 'UPDATE', 'UPDATE']);
  });

  it('only accounting.manage writes; sellers can read the list; another company sees nothing', async () => {
    const mine = await request(app).post('/api/v1/bank-accounts').set(setup.admin.auth).send({ name: 'Private Account', bankName: 'BPR', accountId: '1120' }).expect(201);
    await request(app).post('/api/v1/bank-accounts').set(cashier.auth).send({ name: 'Cashier Account', bankName: 'X', accountId: '1' }).expect(403);
    await request(app).get('/api/v1/bank-accounts').set(cashier.auth).expect(200);
    const stranger = await createTestCompany('OTHER BANK CO');
    const theirs = await request(app).get('/api/v1/bank-accounts?includeInactive=true').set(stranger.admin.auth).expect(200);
    expect(theirs.body.data).toEqual([]);
    await request(app).put(`/api/v1/bank-accounts/${mine.body.id}`).set(stranger.admin.auth).send({ name: 'Taken Over', bankName: 'X', accountId: '1' }).expect(404);
  });
});
