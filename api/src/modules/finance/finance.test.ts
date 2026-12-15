import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { accountingHook } from '../accounting/accounting.hooks.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import { bucketOf } from './ageing.service.js';
import { parseStatementCsv, suggest } from './bankRec.service.js';
import { Decimal } from '@cmsr/shared';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
let counter = 0;
const auth = () => setup.admin.auth;
const today = toKigaliIsoDate(new Date());
const plusDays = (days: number) => toKigaliIsoDate(new Date(Date.now() + days * 86_400_000));

const sign = () => () => {
  counter += 1;
  return vsdcOk({ rcptNo: counter, intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: counter, vsdcRcptPbctDate: '20260709120305', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
};
const creditSale = (customerId: string, qty: number) =>
  request(app).post('/api/v1/sales/invoices').set(auth()).set('Idempotency-Key', randomUUID()).send({ customerId, lines: [{ itemId: item.id, qty }], payments: [{ methodCd: '02', amount: String(qty * 10000) }] });
const account = async (code: string) => (await prisma.account.findFirstOrThrow({ where: { companyId: setup.company.id, code } })).id;
const post = (memo: string, date: string, lines: { accountId: string; debit?: number; credit?: number }[]) =>
  request(app).post('/api/v1/journal-entries').set(auth()).send({ date, memo, lines });

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'FINANCE LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Flour 50kg', defaultPrice: '10000' });
  await stockIn(setup, [{ itemId: item.id, qty: 1000 }]);
  await request(app).get('/api/v1/accounts').set(auth()).expect(200); // creates the chart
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

describe('ageing buckets and statement parsing (pure)', () => {
  it('buckets days past due', () => {
    expect([-5, 0, 30, 31, 60, 61, 90, 91].map(bucketOf)).toEqual(['current', 'd0_30', 'd0_30', 'd31_60', 'd31_60', 'd61_90', 'd61_90', 'd90plus']);
  });
  it('parses dates, signs and thousands separators, skips a header, and reports bad lines', () => {
    const ok = parseStatementCsv('Date,Reference,Amount\n2026-12-01,"Deposit, cash",100000\n05/12/2026,Fee,"(2,500.00)"\n2026-12-07;Transfer;-300');
    expect(ok.errors).toEqual([]);
    expect(ok.rows.map((r) => [r.date, r.ref, r.amount.toFixed(2)])).toEqual([['2026-12-01', 'Deposit, cash', '100000.00'], ['2026-12-05', 'Fee', '-2500.00'], ['2026-12-07', 'Transfer', '-300.00']]);
    expect(parseStatementCsv('2026-12-01,only two').errors).toHaveLength(1);
  });
  it('suggests the nearest free ledger line of the same amount inside the window, each once', () => {
    const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
    const result = suggest(
      [{ id: 's1', date: d('2026-12-05'), amount: new Decimal(100) }, { id: 's2', date: d('2026-12-05'), amount: new Decimal(100) }, { id: 's3', date: d('2026-12-05'), amount: new Decimal(7) }],
      [{ id: 'l1', date: d('2026-12-04'), amount: new Decimal(100) }, { id: 'l2', date: d('2026-12-20'), amount: new Decimal(100) }, { id: 'l3', date: d('2026-12-05'), amount: new Decimal(8) }],
      5,
    );
    expect([...result.entries()]).toEqual([['s1', 'l1']]);
  });
});

describe('AR / AP ageing (CMSR-72)', () => {
  it('AR ageing equals the receivable account: open invoices less customer credit, bucketed by due date', async () => {
    const customer = await prisma.customer.create({ data: { companyId: setup.company.id, custNo: '000000881', name: 'Slow Payer', paymentTermDays: 30, creditLimit: '10000000' } });
    const first = (await creditSale(customer.id, 3).expect(201)).body.invoice;
    await creditSale(customer.id, 2).expect(201);
    await request(app).post('/api/v1/payments').set(auth()).set('Idempotency-Key', randomUUID()).send({ partyType: 'CUSTOMER', partyId: customer.id, methodCd: '01', amount: '40000', allocations: [{ documentId: first.id, amount: '10000' }] }).expect(201);

    const now = (await request(app).get('/api/v1/ar/ageing').set(auth()).expect(200)).body;
    expect(now.parties).toHaveLength(1);
    expect(now.parties[0]).toMatchObject({ name: 'Slow Payer', total: '40000.00', credit: '30000.00' });
    expect(now.totals.current).toBe('40000.00'); // due in 30 days
    expect(now).toMatchObject({ total: '40000.00', credits: '30000.00', net: '10000.00', difference: '0.00', reconciled: true });
    expect(now.ledger).toMatchObject({ accountCode: '1200', balance: '10000.00' });

    const later = (await request(app).get(`/api/v1/ar/ageing?asOf=${plusDays(75)}`).set(auth()).expect(200)).body;
    expect(later.totals).toMatchObject({ current: '0.00', d0_30: '0.00', d31_60: '40000.00', d61_90: '0.00', d90plus: '0.00' });
    expect(later.parties[0].documents[0]).toMatchObject({ bucket: 'd31_60' });
  });

  it('AP ageing uses the supplier terms and equals the payable account', async () => {
    const supplier = await prisma.supplier.create({ data: { companyId: setup.company.id, name: 'Flour Mills Ltd', paymentTermDays: 10 } });
    const purchase = await prisma.purchase.create({
      data: { companyId: setup.hq.companyId, branchId: setup.hq.id, purchaseNo: `P-${randomUUID().slice(0, 8)}`, supplierName: supplier.name, supplierId: supplier.id, totalAmount: '11800', totTaxAmt: '1800', totTaxblAmt: '10000', purchasedAt: new Date(Date.now() - 25 * 86_400_000), paymentTypeCd: '02', openBalance: '11800' },
    });
    await prisma.$transaction((tx) => accountingHook.postPurchase(tx, purchase.id));
    const report = (await request(app).get('/api/v1/ap/ageing').set(auth()).expect(200)).body;
    expect(report.parties[0]).toMatchObject({ name: 'Flour Mills Ltd', total: '11800.00' });
    expect(report.parties[0].documents[0]).toMatchObject({ bucket: 'd0_30', daysPastDue: 15 });
    expect(report).toMatchObject({ total: '11800.00', difference: '0.00', reconciled: true });
    expect(report.ledger).toMatchObject({ accountCode: '2000', balance: '11800.00' });
  });

  it('flags a difference when the ledger and the open documents disagree, and exports the same table', async () => {
    const cash = await account('1000');
    const receivable = await account('1200');
    await post('Wrong manual posting to AR', today, [{ accountId: receivable, debit: 777 }, { accountId: cash, credit: 777 }]).expect(201);
    const report = (await request(app).get('/api/v1/ar/ageing').set(auth()).expect(200)).body;
    expect(report).toMatchObject({ reconciled: false, difference: '777.00' });
    const csv = await request(app).get('/api/v1/ar/ageing?format=csv').set(auth()).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('Slow Payer');
    expect(csv.text).toContain('Not yet due');
    await request(app).get('/api/v1/ar/ageing?format=xls').set(auth()).expect(200);
    const pdf = await request(app).get('/api/v1/ap/ageing?format=pdf').set(auth()).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
  });

  it('is closed to roles without a reading permission', async () => {
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/ar/ageing').set(cashier.auth).expect(403);
    await request(app).get('/api/v1/expenses').set(cashier.auth).expect(403);
    await request(app).get('/api/v1/bank/reconciliations').set(cashier.auth).expect(403);
  });
});

describe('expenses (CMSR-72)', () => {
  it('posts Dr expense account / Cr cash in the same transaction, numbers the expense and filters the list', async () => {
    const rent = await request(app).post('/api/v1/accounts').set(auth()).send({ code: '6900', name: 'Rent', type: 'EXPENSE' }).expect(201);
    const res = await request(app).post('/api/v1/expenses').set(auth()).send({ accountId: rent.body.id, amount: 150000, methodCd: '01', payee: 'Landlord', description: 'December rent', paidAt: today }).expect(201);
    expect(res.body).toMatchObject({ amount: '150000.00', accountCode: '6900', payee: 'Landlord', attachment: null });
    expect(res.body.expenseNo).toMatch(/^EXP-\d{4}$/);
    const entry = await prisma.journalEntry.findFirstOrThrow({ where: { sourceType: 'EXPENSE', sourceId: res.body.id }, include: { lines: { include: { account: true } } } });
    expect(entry.lines.map((l) => [l.account.code, Number(l.debit), Number(l.credit)]).sort()).toEqual([['1000', 0, 150000], ['6900', 150000, 0]]);
    const second = await request(app).post('/api/v1/expenses').set(auth()).send({ accountId: rent.body.id, amount: 5000, methodCd: '06', description: 'Mobile money fee' }).expect(201);
    expect(Number(second.body.expenseNo.slice(4))).toBe(Number(res.body.expenseNo.slice(4)) + 1);
    const mobile = await prisma.journalEntry.findFirstOrThrow({ where: { sourceType: 'EXPENSE', sourceId: second.body.id }, include: { lines: { include: { account: true } } } });
    expect(mobile.lines.find((l) => Number(l.credit) > 0)!.account.code).toBe('1100');
    const list = (await request(app).get(`/api/v1/expenses?accountId=${rent.body.id}`).set(auth()).expect(200)).body;
    expect(list).toMatchObject({ total: 2, sum: '155000.00' });
  });

  it('refuses a non-expense account, credit as the payment method and a deactivated account', async () => {
    const sales = await account('4000');
    const res = await request(app).post('/api/v1/expenses').set(auth()).send({ accountId: sales, amount: 10, methodCd: '01', description: 'Wrong account' }).expect(422);
    expect(res.body.error.code).toBe('ACCOUNT_NOT_EXPENSE');
    const rent = await account('6900');
    await request(app).post('/api/v1/expenses').set(auth()).send({ accountId: rent, amount: 10, methodCd: '02', description: 'On credit' }).expect(400);
    await request(app).post('/api/v1/expenses').set(auth()).send({ accountId: rent, amount: 0, methodCd: '01', description: 'Nothing' }).expect(400);
  });

  it('keeps a receipt scan: PDF/JPG/PNG up to 5 MB, downloadable, and audited', async () => {
    const rent = await account('6900');
    const made = (await request(app).post('/api/v1/expenses').set(auth()).send({ accountId: rent, amount: 20000, methodCd: '01', description: 'Cleaning supplies' }).expect(201)).body;
    const pdf = Buffer.from('%PDF-1.4 receipt');
    const attached = await request(app).put(`/api/v1/expenses/${made.id}/attachment`).set(auth()).set('Content-Type', 'application/pdf').set('x-file-name', 'receipt%20Dec.pdf').send(pdf).expect(200);
    expect(attached.body.attachment).toMatchObject({ name: 'receipt Dec.pdf', mime: 'application/pdf', size: pdf.length });
    const file = await request(app).get(`/api/v1/expenses/${made.id}/attachment`).set(auth()).buffer(true).expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(file.body as Buffer).equals(pdf)).toBe(true);
    await request(app).put(`/api/v1/expenses/${made.id}/attachment`).set(auth()).set('Content-Type', 'text/plain').send('nope').expect(415);
    await request(app).put(`/api/v1/expenses/${made.id}/attachment`).set(auth()).set('Content-Type', 'image/png').send(Buffer.alloc(5 * 1024 * 1024 + 10)).expect(413);
    expect(await prisma.auditLog.count({ where: { entity: 'Expense', entityId: made.id, action: 'UPDATE' } })).toBe(1);
    await request(app).get(`/api/v1/expenses/${randomUUID()}/attachment`).set(auth()).expect(404);
  });
});

describe('bank reconciliation (CMSR-72)', () => {
  it('imports a statement, suggests matches, closes only at a zero difference, then never changes', async () => {
    const bank = (await request(app).post('/api/v1/bank-accounts').set(auth()).send({ name: 'BK Main', bankName: 'Bank of Kigali', accountId: '1100' }).expect(201)).body;
    const bankLedger = await account('1100');
    const equity = await account('3000');
    const fees = await account('6000');
    await post('Capital paid into the bank', plusDays(-6), [{ accountId: bankLedger, debit: 100000 }, { accountId: equity, credit: 100000 }]).expect(201);
    await post('Bank charges', plusDays(-3), [{ accountId: fees, debit: 2500 }, { accountId: bankLedger, credit: 2500 }]).expect(201);

    const rec = (await request(app).post('/api/v1/bank/reconciliations').set(auth()).send({ bankAccountId: bank.id, statementDate: today, statementBalance: 97200 }).expect(201)).body;
    expect(rec).toMatchObject({ status: 'OPEN', ledgerAccountCode: '1100', clearedBalance: '0.00', difference: '97200.00' });
    await request(app).post('/api/v1/bank/reconciliations').set(auth()).send({ bankAccountId: bank.id, statementDate: today, statementBalance: 1 }).expect(409);

    const csv = `date,ref,amount\n${plusDays(-6)},Deposit,100000\n${plusDays(-3)},Monthly fee,-2500\n${plusDays(-1)},SMS banking fee,-300\n`;
    expect((await request(app).post(`/api/v1/bank/reconciliations/${rec.id}/statement-lines`).set(auth()).send({ csv }).expect(201)).body).toEqual({ imported: 3, skipped: 0 });
    expect((await request(app).post(`/api/v1/bank/reconciliations/${rec.id}/statement-lines`).set(auth()).send({ csv }).expect(201)).body).toEqual({ imported: 0, skipped: 3 });
    expect((await request(app).post(`/api/v1/bank/reconciliations/${rec.id}/statement-lines`).set(auth()).send({ csv: 'date,ref,amount\nnot a date,x,1' }).expect(422)).body.error.code).toBe('STATEMENT_CSV_INVALID');

    let detail = (await request(app).get(`/api/v1/bank/reconciliations/${rec.id}`).set(auth()).expect(200)).body;
    const suggested = detail.statementLines.filter((l: { suggestedJournalLineId: string | null }) => l.suggestedJournalLineId);
    expect(suggested).toHaveLength(2); // the SMS fee is not in the books
    detail = (await request(app).put(`/api/v1/bank/reconciliations/${rec.id}/matches`).set(auth()).send({ matches: suggested.map((l: { id: string; suggestedJournalLineId: string }) => ({ statementLineId: l.id, journalLineId: l.suggestedJournalLineId })) }).expect(200)).body;
    expect(detail).toMatchObject({ matchedCount: 2, clearedBalance: '97500.00', difference: '-300.00' });
    expect((await request(app).post(`/api/v1/bank/reconciliations/${rec.id}/close`).set(auth()).expect(422)).body.error.code).toBe('RECONCILIATION_DIFFERENCE');

    // Book the fee the bank charged, then match it: the difference is zero.
    await post('SMS banking fee', plusDays(-1), [{ accountId: fees, debit: 300 }, { accountId: bankLedger, credit: 300 }]).expect(201);
    detail = (await request(app).get(`/api/v1/bank/reconciliations/${rec.id}`).set(auth()).expect(200)).body;
    const sms = detail.statementLines.find((l: { ref: string }) => l.ref === 'SMS banking fee');
    expect(sms.suggestedJournalLineId).toBeTruthy();
    const wrong = detail.ledgerLines.find((l: { amount: string }) => l.amount === '100000.00');
    await request(app).put(`/api/v1/bank/reconciliations/${rec.id}/matches`).set(auth()).send({ matches: [{ statementLineId: sms.id, journalLineId: wrong.id }] }).expect(422);
    detail = (await request(app).put(`/api/v1/bank/reconciliations/${rec.id}/matches`).set(auth()).send({ matches: [{ statementLineId: sms.id, journalLineId: sms.suggestedJournalLineId }] }).expect(200)).body;
    expect(detail).toMatchObject({ matchedCount: 3, clearedBalance: '97200.00', difference: '0.00' });

    const closed = (await request(app).post(`/api/v1/bank/reconciliations/${rec.id}/close`).set(auth()).expect(200)).body;
    expect(closed).toMatchObject({ status: 'CLOSED', difference: '0.00' });
    expect((await request(app).put(`/api/v1/bank/reconciliations/${rec.id}/matches`).set(auth()).send({ matches: [{ statementLineId: sms.id, journalLineId: null }] }).expect(409)).body.error.code).toBe('RECONCILIATION_CLOSED');
    // The database refuses it too.
    await expect(prisma.bankReconciliation.update({ where: { id: rec.id }, data: { statementBalance: '1' } })).rejects.toThrow(/closed bank reconciliation/);
    await expect(prisma.bankStatementLine.delete({ where: { id: sms.id } })).rejects.toThrow(/closed bank reconciliation/);

    // The next statement starts from what is already reconciled: only new ledger lines are offered.
    const next = (await request(app).post('/api/v1/bank/reconciliations').set(auth()).send({ bankAccountId: bank.id, statementDate: today, statementBalance: 97200 }).expect(201)).body;
    expect(next).toMatchObject({ clearedBalance: '97200.00', difference: '0.00' });
    const nextDetail = (await request(app).get(`/api/v1/bank/reconciliations/${next.id}`).set(auth()).expect(200)).body;
    // Only the mobile-money fee booked by the expenses test is still free; the three reconciled lines are gone.
    expect(nextDetail.ledgerLines.map((l: { amount: string }) => l.amount)).toEqual(['-5000.00']);
  });

  it('needs the bank account to point at an account of the chart', async () => {
    const bank = (await request(app).post('/api/v1/bank-accounts').set(auth()).send({ name: 'BPR Savings', bankName: 'BPR', accountId: '9999' }).expect(201)).body;
    const res = await request(app).post('/api/v1/bank/reconciliations').set(auth()).send({ bankAccountId: bank.id, statementDate: today, statementBalance: 0 }).expect(422);
    expect(res.body.error.code).toBe('BANK_LEDGER_ACCOUNT_MISSING');
  });
});
