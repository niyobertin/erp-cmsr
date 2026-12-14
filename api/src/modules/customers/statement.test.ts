import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashPassword } from '../../lib/authService.js';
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
let manager: Awaited<ReturnType<typeof createTestUser>>;
const MANAGER_PIN = '2468';

const sign = () => () => {
  counter += 1;
  return vsdcOk({ rcptNo: counter, intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: counter, vsdcRcptPbctDate: '20260709120305', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
};

const customer = (overrides: Record<string, unknown> = {}) =>
  prisma.customer.create({
    data: { companyId: setup.company.id, custNo: String(Math.floor(Math.random() * 1e9)).padStart(9, '0'), name: 'Statement Customer', paymentTermDays: 30, creditLimit: '100000', ...overrides },
  });

const sale = (body: Record<string, unknown>, auth = setup.admin.auth) =>
  request(app).post('/api/v1/sales/invoices').set(auth).set('Idempotency-Key', randomUUID()).send(body);
const creditSale = (customerId: string, qty: number, extra: Record<string, unknown> = {}, auth = setup.admin.auth) =>
  sale({ customerId, lines: [{ itemId: item.id, qty }], payments: [{ methodCd: '02', amount: String(qty * 10000) }], ...extra }, auth);
const override = (body: Record<string, unknown>, auth = cashier.auth) => request(app).post('/api/v1/auth/override').set(auth).send(body);

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'STATEMENT LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Rice 25kg', defaultPrice: '10000' });
  await stockIn(setup, [{ itemId: item.id, qty: 1000 }]);
  cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
  manager = await createTestUser({ roleId: setup.roles.Manager, companyId: setup.company.id, branchIds: [setup.hq.id] });
  await prisma.user.update({ where: { id: manager.user.id }, data: { posPinHash: await hashPassword(MANAGER_PIN) } });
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

describe('customer statement (CMSR-40)', () => {
  it('lists credit sales and refunds with a running balance that matches the open balance', async () => {
    const buyer = await customer();
    const cash = await sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '10000' }] }).expect(201);
    const first = await creditSale(buyer.id, 2).expect(201); // 20 000 on credit
    const mixed = await sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 3 }], payments: [{ methodCd: '01', amount: '10000' }, { methodCd: '02', amount: '20000' }] }).expect(201);
    const refund = await request(app)
      .post(`/api/v1/sales/invoices/${first.body.invoice.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Damaged bags', recipientName: 'Statement Customer', payments: [{ methodCd: '01', amount: 10000 }] })
      .expect(201);

    const res = await request(app).get(`/api/v1/customers/${buyer.id}/statement`).set(setup.admin.auth).expect(200);
    expect(res.body.lines.map((line: { kind: string; reference: string; debit: string; credit: string; balance: string }) => [line.kind, line.reference, line.debit, line.credit, line.balance])).toEqual([
      ['INVOICE', `NS ${first.body.invoice.invcNo}`, '20000.00', '0.00', '20000.00'],
      ['INVOICE', `NS ${mixed.body.invoice.invcNo}`, '20000.00', '0.00', '40000.00'],
      ['REFUND', `NR ${refund.body.invoice.invcNo}`, '0.00', '10000.00', '30000.00'],
    ]);
    // The cash-only sale never appears: it created no receivable.
    expect(res.body.lines.some((line: { invoiceId: string }) => line.invoiceId === cash.body.invoice.id)).toBe(false);
    expect(res.body).toMatchObject({ openingBalance: '0.00', totalDebit: '40000.00', totalCredit: '10000.00', closingBalance: '30000.00' });
    expect(res.body.customer).toMatchObject({ name: 'Statement Customer', paymentTermDays: 30, creditLimit: '100000.00' });
    expect(res.body.company).toMatchObject({ tin: setup.company.tin });

    // The statement and the credit summary agree.
    const credit = await request(app).get(`/api/v1/customers/${buyer.id}/credit`).set(setup.admin.auth).expect(200);
    expect(credit.body).toEqual({ customerId: buyer.id, limit: '100000.00', outstanding: '30000.00', available: '70000.00', paymentTermDays: 30 });
  });

  it('only cancels what is still owed when a refund is bigger than the credit part', async () => {
    const buyer = await customer();
    const mixed = await sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 2 }], payments: [{ methodCd: '01', amount: '15000' }, { methodCd: '02', amount: '5000' }] }).expect(201);
    await request(app)
      .post(`/api/v1/sales/invoices/${mixed.body.invoice.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ lineId: item.id, qty: 2 }], refundReasonCd: '01', justification: 'Whole order returned', recipientName: 'Statement Customer', payments: [{ methodCd: '01', amount: 20000 }] })
      .expect(201);
    const res = await request(app).get(`/api/v1/customers/${buyer.id}/statement`).set(setup.admin.auth).expect(200);
    expect(res.body.lines.map((line: { debit: string; credit: string; balance: string }) => [line.debit, line.credit, line.balance])).toEqual([
      ['5000.00', '0.00', '5000.00'],
      ['0.00', '5000.00', '0.00'],
    ]);
    expect(res.body.closingBalance).toBe('0.00');
  });

  it('carries the balance into a period (opening balance) and rejects a reversed range', async () => {
    const buyer = await customer();
    await creditSale(buyer.id, 1).expect(201);
    const today = new Date().toISOString().slice(0, 10);
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const later = await request(app).get(`/api/v1/customers/${buyer.id}/statement?from=${future}&to=${future}`).set(setup.admin.auth).expect(200);
    expect(later.body).toMatchObject({ openingBalance: '10000.00', lines: [], closingBalance: '10000.00' });
    const reversed = await request(app).get(`/api/v1/customers/${buyer.id}/statement?from=${future}&to=${today}`).set(setup.admin.auth).expect(400);
    expect(reversed.body.error.code).toBe('STATEMENT_RANGE_INVALID');
  });

  it('exports the statement to PDF, audited, and keeps other companies and writers out', async () => {
    const buyer = await customer();
    await creditSale(buyer.id, 1).expect(201);
    const pdf = await request(app).get(`/api/v1/customers/${buyer.id}/statement.pdf`).set(setup.admin.auth).buffer().parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toContain(`statement-${buyer.custNo}`);
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect(await prisma.auditLog.count({ where: { action: 'EXPORT', entity: 'Customer', entityId: buyer.id } })).toBe(1);

    const stranger = await createTestCompany('OTHER STATEMENT CO');
    await request(app).get(`/api/v1/customers/${buyer.id}/statement`).set(stranger.admin.auth).expect(404);
    await request(app).get(`/api/v1/customers/${buyer.id}/credit`).set(stranger.admin.auth).expect(404);
    const auditor = await createTestUser({ role: 'Auditor', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get(`/api/v1/customers/${buyer.id}/statement`).set(auditor.auth).expect(200);
    const stockKeeper = await createTestUser({ roleId: setup.roles.StockKeeper, companyId: setup.company.id });
    await request(app).get(`/api/v1/customers/${buyer.id}/statement`).set(stockKeeper.auth).expect(403);
  });
});

describe('credit limit check (CMSR-40)', () => {
  it('lets credit up to the limit through and blocks what goes over it', async () => {
    const buyer = await customer({ creditLimit: '50000' });
    await creditSale(buyer.id, 3).expect(201); // 30 000 of 50 000
    const over = await creditSale(buyer.id, 3).expect(422);
    expect(over.body.error.code).toBe('CREDIT_LIMIT_EXCEEDED');
    expect(over.body.error.details).toEqual({ customerId: buyer.id, limit: '50000.00', outstanding: '30000.00', creditAmount: '30000.00', available: '20000.00', noCredit: false });
    await creditSale(buyer.id, 2).expect(201); // exactly the 20 000 that are left
    const credit = await request(app).get(`/api/v1/customers/${buyer.id}/credit`).set(setup.admin.auth).expect(200);
    expect(credit.body).toMatchObject({ outstanding: '50000.00', available: '0.00' });
    await creditSale(buyer.id, 1).expect(422);
    // A cash sale is never affected by the limit.
    await sale({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '10000' }] }).expect(201);
  });

  it('a credit limit of 0 means no credit at all', async () => {
    const buyer = await customer({ creditLimit: '0' });
    const res = await creditSale(buyer.id, 1).expect(422);
    expect(res.body.error).toMatchObject({ code: 'CREDIT_LIMIT_EXCEEDED', details: { noCredit: true, limit: '0.00', available: '0.00' } });
  });

  it('counts credit that is still waiting for the VSDC, so two sales cannot both slip under the limit', async () => {
    const buyer = await customer({ creditLimit: '30000' });
    const first = await creditSale(buyer.id, 2).expect(201);
    // Simulate an in-flight credit sale of the same customer: PENDING_SIGNATURE keeps its open balance.
    await prisma.$executeRaw`ALTER TABLE "SalesInvoice" DISABLE TRIGGER trg_block_approved_invoice`;
    try {
      await prisma.$executeRaw`UPDATE "SalesInvoice" SET status = 'PENDING_SIGNATURE' WHERE id = ${first.body.invoice.id}::uuid`;
    } finally {
      await prisma.$executeRaw`ALTER TABLE "SalesInvoice" ENABLE TRIGGER trg_block_approved_invoice`;
    }
    const credit = await request(app).get(`/api/v1/customers/${buyer.id}/credit`).set(setup.admin.auth).expect(200);
    expect(credit.body.outstanding).toBe('20000.00');
    await creditSale(buyer.id, 2).expect(422);
  });
});

describe('manager override (CMSR-40)', () => {
  const body = (customerId: string, extra: Record<string, unknown> = {}) => ({ managerUsername: manager.user.username, pin: MANAGER_PIN, reason: 'Long-standing customer, pays monthly', customerId, ...extra });

  it('lets a manager allow ONE credit sale above the limit; the token works once', async () => {
    const buyer = await customer({ creditLimit: '10000' });
    await creditSale(buyer.id, 3, {}, cashier.auth).expect(422);
    const issued = await override(body(buyer.id)).expect(200);
    expect(issued.body).toMatchObject({ overrideToken: expect.stringMatching(/^[A-Za-z0-9_-]{40,}$/), managerName: expect.any(String) });
    expect(new Date(issued.body.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(issued.body.expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 5 * 60_000 + 1000);

    // Only the hash is stored.
    const stored = await prisma.salesOverride.findFirstOrThrow({ where: { managerId: manager.user.id, customerId: buyer.id } });
    expect(stored.tokenHash).toHaveLength(64);
    expect(stored.tokenHash).not.toBe(issued.body.overrideToken);

    const ok = await creditSale(buyer.id, 3, { overrideToken: issued.body.overrideToken }, cashier.auth).expect(201);
    expect(ok.body.invoice.openBalance).toBe('30000.00');
    // The same token cannot be used again.
    const again = await creditSale(buyer.id, 1, { overrideToken: issued.body.overrideToken }, cashier.auth).expect(403);
    expect(again.body.error.code).toBe('OVERRIDE_INVALID');

    // Audit: who allowed it (with the reason), and where it was used.
    const used = await prisma.salesOverride.findUniqueOrThrow({ where: { id: stored.id } });
    expect(used.usedInvoiceId).toBe(ok.body.invoice.id);
    const logs = await prisma.auditLog.findMany({ where: { entity: 'SalesOverride', entityId: stored.id }, orderBy: { id: 'asc' } });
    expect(logs.map((log) => [log.action, log.userId, log.reason])).toEqual([
      ['CREATE', cashier.user.id, 'Long-standing customer, pays monthly'],
      ['UPDATE', cashier.user.id, 'Long-standing customer, pays monthly'],
    ]);
    expect(logs[0]!.after).toMatchObject({ managerId: manager.user.id, customerId: buyer.id });
    expect(logs[1]!.after).toMatchObject({ usedInvoiceId: ok.body.invoice.id, limit: '10000.00', creditAmount: '30000.00' });
    expect(JSON.stringify(logs.map((log) => ({ ...log, id: String(log.id) })))).not.toContain(issued.body.overrideToken);
  });

  it('refuses an expired token and a token for another customer', async () => {
    const buyer = await customer({ creditLimit: '10000' });
    const other = await customer({ creditLimit: '10000' });
    const expired = await override(body(buyer.id)).expect(200);
    await prisma.salesOverride.updateMany({ where: { tokenHash: { not: '' }, customerId: buyer.id, usedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await creditSale(buyer.id, 3, { overrideToken: expired.body.overrideToken }, cashier.auth).expect(403)).body.error.code).toBe('OVERRIDE_INVALID');

    const forOther = await override(body(other.id)).expect(200);
    expect((await creditSale(buyer.id, 3, { overrideToken: forOther.body.overrideToken }, cashier.auth).expect(403)).body.error.code).toBe('OVERRIDE_INVALID');
    // ... and it still works for the customer it was issued for.
    await creditSale(other.id, 3, { overrideToken: forOther.body.overrideToken }, cashier.auth).expect(201);
  });

  it('an override token is not a way around anything else: a garbage token is refused', async () => {
    const buyer = await customer({ creditLimit: '10000' });
    const res = await creditSale(buyer.id, 3, { overrideToken: 'x'.repeat(43) }, cashier.auth).expect(403);
    expect(res.body.error.code).toBe('OVERRIDE_INVALID');
  });

  it('checks the manager: wrong PIN, unknown user, a user without the override permission, and lockout', async () => {
    const buyer = await customer();
    expect((await override(body(buyer.id, { pin: '1111' })).expect(401)).body.error.code).toBe('MANAGER_CREDENTIALS_INVALID');
    expect((await override(body(buyer.id, { managerUsername: 'nobody-here' })).expect(401)).body.error.code).toBe('MANAGER_CREDENTIALS_INVALID');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: manager.user.id } })).failedLogins).toBe(1);
    await override(body(buyer.id)).expect(200); // a right PIN resets the counter
    expect((await prisma.user.findUniqueOrThrow({ where: { id: manager.user.id } })).failedLogins).toBe(0);

    // A cashier cannot approve, even with their own correct PIN.
    await prisma.user.update({ where: { id: cashier.user.id }, data: { posPinHash: await hashPassword('1357') } });
    const denied = await override(body(buyer.id, { managerUsername: cashier.user.username, pin: '1357' })).expect(403);
    expect(denied.body.error.code).toBe('MANAGER_NOT_ALLOWED');

    // A manager of another company is not found.
    const stranger = await createTestCompany('OTHER OVERRIDE CO');
    await prisma.user.update({ where: { id: stranger.admin.user.id }, data: { posPinHash: await hashPassword('9753') } });
    expect((await override(body(buyer.id, { managerUsername: stranger.admin.user.username, pin: '9753' })).expect(401)).body.error.code).toBe('MANAGER_CREDENTIALS_INVALID');

    // Five wrong PINs lock the manager account.
    const lockMe = await createTestUser({ roleId: setup.roles.Manager, companyId: setup.company.id });
    await prisma.user.update({ where: { id: lockMe.user.id }, data: { posPinHash: await hashPassword('5555') } });
    for (let i = 0; i < 5; i += 1) await override(body(buyer.id, { managerUsername: lockMe.user.username, pin: '0000' })).expect(401);
    expect((await override(body(buyer.id, { managerUsername: lockMe.user.username, pin: '5555' })).expect(423)).body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('validates the request and needs a signed-in seller', async () => {
    const buyer = await customer();
    await override(body(buyer.id, { reason: 'no' })).expect(400);
    await override(body(buyer.id, { pin: 'abcd' })).expect(400);
    await override(body(randomUUID())).expect(404);
    await request(app).post('/api/v1/auth/override').send(body(buyer.id)).expect(401);
  });

  it('gives the override back when the invoice is not signed, so the same token can be used again', async () => {
    const buyer = await customer({ creditLimit: '10000' });
    const issued = await override(body(buyer.id)).expect(200);
    vsdc.reply(SAVE_SALES_PATH, () => vsdcOk(null, '900'));
    await creditSale(buyer.id, 3, { overrideToken: issued.body.overrideToken }, cashier.auth);
    const row = await prisma.salesOverride.findFirstOrThrow({ where: { customerId: buyer.id } });
    expect(row).toMatchObject({ usedAt: null, usedInvoiceId: null });
    vsdc.reply(SAVE_SALES_PATH, sign());
    await creditSale(buyer.id, 3, { overrideToken: issued.body.overrideToken }, cashier.auth).expect(201);
  });

  it('also guards invoicing a sales order, and the token passes through to it', async () => {
    const buyer = await customer({ creditLimit: '10000' });
    const created = await request(app).post('/api/v1/sales-orders').set(setup.admin.auth).send({ customerId: buyer.id, lines: [{ itemId: item.id, qty: 3 }] }).expect(201);
    await request(app).post(`/api/v1/sales-orders/${created.body.id}/confirm`).set(setup.admin.auth).expect(200);
    const invoice = (extra: Record<string, unknown> = {}) =>
      request(app).post(`/api/v1/sales-orders/${created.body.id}/invoice`).set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ payments: [{ methodCd: '02', amount: '30000' }], ...extra });
    expect((await invoice().expect(422)).body.error.code).toBe('CREDIT_LIMIT_EXCEEDED');
    expect((await request(app).get(`/api/v1/sales-orders/${created.body.id}`).set(setup.admin.auth)).body.status).toBe('CONFIRMED');
    const issued = await override(body(buyer.id), setup.admin.auth).expect(200);
    const ok = await invoice({ overrideToken: issued.body.overrideToken }).expect(201);
    expect(ok.body.invoice.openBalance).toBe('30000.00');
    expect(ok.body.order.status).toBe('INVOICED');
  });

  it('never deletes the override history', async () => {
    const buyer = await customer();
    await override(body(buyer.id)).expect(200);
    await expect(prisma.salesOverride.deleteMany({ where: { customerId: buyer.id } })).rejects.toThrow(/cannot be deleted/);
  });
});
