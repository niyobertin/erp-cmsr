import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import { accountingHook } from './accounting.hooks.js';
import { postEntry } from './ledger.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
let counter = 0;
const auth = () => setup.admin.auth;
const today = toKigaliIsoDate(new Date());
const plusDays = (days: number) => toKigaliIsoDate(new Date(Date.now() + days * 86_400_000));
const get = (path: string, who = auth()) => request(app).get(`/api/v1${path}`).set(who);
const account = async (code: string) => (await prisma.account.findFirstOrThrow({ where: { companyId: setup.company.id, code } })).id;
const manual = (memo: string, date: string, lines: { accountId: string; debit?: number; credit?: number }[]) =>
  request(app).post('/api/v1/journal-entries').set(auth()).send({ date, memo, lines });

const sign = () => () => {
  counter += 1;
  return vsdcOk({ rcptNo: counter, intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: counter, vsdcRcptPbctDate: '20260709120305', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
};
const sale = (qty: number, methodCd = '01', extra: Record<string, unknown> = {}) =>
  request(app).post('/api/v1/sales/invoices').set(auth()).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty }], payments: [{ methodCd, amount: String(qty * 10000) }], ...extra });

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'STATEMENTS LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Flour 50kg', defaultPrice: '10000', costPrice: '6000' });
  await stockIn(setup, [{ itemId: item.id, qty: 1000 }]);
  await get('/accounts').expect(200);
  vsdc.reply(SAVE_SALES_PATH, sign());
  for (const path of ['/stock/saveStockItems', '/stockMaster/saveStockMaster']) vsdc.reply(path, () => vsdcOk(null));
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

describe('trial balance, profit and loss, balance sheet (CMSR-73)', () => {
  beforeAll(async () => {
    // A mixed month: cash and mobile-money sales, a refund, a purchase, an expense, capital and last year's profit.
    const cash = await account('1000');
    const equity = await account('3000');
    const sales = await account('4000');
    await manual('Capital', today, [{ accountId: cash, debit: 5_000_000 }, { accountId: equity, credit: 5_000_000 }]).expect(201);
    await manual('Last year trading', '2025-06-10', [{ accountId: cash, debit: 40_000 }, { accountId: sales, credit: 40_000 }]).expect(201);
    await sale(3).expect(201);
    const second = (await sale(2, '06').expect(201)).body.invoice;
    await request(app)
      .post(`/api/v1/sales/invoices/${second.id}/refund`)
      .set(auth())
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Customer returned one', recipientName: 'Walk-in', payments: [{ methodCd: '06', amount: 10000 }] })
      .expect(201);
    const purchase = await prisma.purchase.create({
      data: { companyId: setup.company.id, branchId: setup.hq.id, purchaseNo: `P-${randomUUID().slice(0, 8)}`, supplierName: 'Mills', totalAmount: '118000', totTaxAmt: '18000', totTaxblAmt: '100000', purchasedAt: new Date(), paymentTypeCd: '01' },
    });
    await prisma.$transaction((tx) => accountingHook.postPurchase(tx, purchase.id));
    const rent = (await request(app).post('/api/v1/accounts').set(auth()).send({ code: '6900', name: 'Rent', type: 'EXPENSE', parentId: null }).expect(201)).body;
    await request(app).post('/api/v1/expenses').set(auth()).send({ accountId: rent.id, amount: 150000, methodCd: '01', description: 'Rent' }).expect(201);
  });

  it('the trial balance nets to zero, opening to closing', async () => {
    const tb = (await get(`/accounting/trial-balance?asOf=${today}`).expect(200)).body;
    expect(tb.balanced).toBe(true);
    expect(tb.totals.debit).toBe(tb.totals.credit);
    expect(tb.totals.closing).toBe('0.00');
    expect(tb.totals.opening).toBe('0.00');
    expect(tb.scope).toMatchObject({ consolidated: true });
    // 2025's entry is opening balance in 2026; this year's activity is in the period columns.
    const cash = tb.rows.find((r: { code: string }) => r.code === '1000');
    expect(cash.opening).toBe('40000.00');
    expect(Number(cash.closing)).toBe(Number(cash.opening) + Number(cash.debit) - Number(cash.credit));
    // The same figures for the whole year to date when the period starts in 2025.
    const wide = (await get(`/accounting/trial-balance?from=2025-01-01&asOf=${today}`).expect(200)).body;
    expect(wide.rows.find((r: { code: string }) => r.code === '1000').opening).toBe('0.00');
    expect(wide.balanced).toBe(true);
  });

  it('profit and loss ties to the margin report (net sales and cost of goods sold)', async () => {
    const pl = (await get(`/accounting/profit-loss?from=${today}&to=${today}`).expect(200)).body;
    const margin = (await get(`/reports/margin?from=${today}&to=${today}`).expect(200)).body;
    expect(pl.totals.income).toBe(margin.totals.netSales);
    expect(pl.totals.costOfSales).toBe(margin.totals.cogs);
    expect(Number(pl.totals.income)).toBeGreaterThan(0);
    expect(Number(pl.totals.costOfSales)).toBeGreaterThan(0);
    expect(pl.totals.grossProfit).toBe((Number(pl.totals.income) - Number(pl.totals.costOfSales)).toFixed(2));
    expect(pl.expenses.map((r: { code: string }) => r.code)).toContain('6900');
    expect(pl.totals.netProfit).toBe((Number(pl.totals.grossProfit) - Number(pl.totals.expenses)).toFixed(2));
    expect(pl.income[0]).toMatchObject({ code: '4000', compare: null });
  });

  it('adds a comparison column: previous period and previous year', async () => {
    const year = (await get(`/accounting/profit-loss?from=2026-01-01&to=${today}&compare=previousYear`).expect(200)).body;
    expect(year).toMatchObject({ compareFrom: '2025-01-01', compareTo: `2025${today.slice(4)}` });
    expect(year.totals.compare.income).toBe('40000.00'); // last year's trading
    expect(year.income.find((r: { code: string }) => r.code === '4000').compare).toBe('40000.00');
    const prev = (await get(`/accounting/profit-loss?from=${today}&to=${today}&compare=previousPeriod`).expect(200)).body;
    expect(prev.compareTo).toBe(plusDays(-1));
    expect(prev.compareFrom).toBe(plusDays(-1));
  });

  it('the balance sheet balances and carries retained and current-period earnings', async () => {
    const bs = (await get(`/accounting/balance-sheet?asOf=${today}`).expect(200)).body;
    expect(bs.balanced).toBe(true);
    expect(bs.totals.assets).toBe(bs.totals.liabilitiesAndEquity);
    const names = bs.equity.map((r: { name: string }) => r.name);
    expect(names).toContain('Retained earnings (previous years)');
    expect(names).toContain('Current-period earnings');
    expect(bs.equity.find((r: { name: string }) => r.name === 'Retained earnings (previous years)').amount).toBe('40000.00');
    const pl = (await get(`/accounting/profit-loss?from=2026-01-01&to=${today}`).expect(200)).body;
    expect(bs.equity.find((r: { name: string }) => r.name === 'Current-period earnings').amount).toBe(pl.totals.netProfit);
    // As of last year the balance sheet is smaller and still balanced.
    const old = (await get('/accounting/balance-sheet?asOf=2025-12-31').expect(200)).body;
    expect(old).toMatchObject({ balanced: true });
    expect(old.totals.assets).toBe('40000.00');
  });

  it('exports each statement as csv, Excel and PDF', async () => {
    for (const path of ['trial-balance', 'profit-loss', 'balance-sheet']) {
      const csv = await get(`/accounting/${path}?format=csv`).expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('Code');
      await get(`/accounting/${path}?format=xls`).expect(200);
      expect((await get(`/accounting/${path}?format=pdf`).expect(200)).headers['content-type']).toBe('application/pdf');
    }
  });

  it('keeps the consolidated statements for users who see every branch', async () => {
    const other = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '07', name: 'Second branch', isHq: false } });
    try {
      const hqOnly = await createTestUser({ roleId: setup.roles.Accountant, companyId: setup.company.id, branchIds: [setup.hq.id] });
      const both = await createTestUser({ roleId: setup.roles.Accountant, companyId: setup.company.id, branchIds: [setup.hq.id, other.id] });
      expect((await get('/accounting/trial-balance', hqOnly.auth).expect(403)).body.error.code).toBe('CONSOLIDATED_NOT_ALLOWED');
      const one = (await get(`/accounting/trial-balance?branchId=${setup.hq.id}`, hqOnly.auth).expect(200)).body;
      expect(one.scope).toMatchObject({ consolidated: false, branchName: expect.any(String) });
      expect((await get(`/accounting/trial-balance?branchId=${other.id}`, hqOnly.auth).expect(403)).body.error.code).toBe('BRANCH_FORBIDDEN');
      // Everything was posted at HQ: the second branch is empty, HQ is the whole company.
      const empty = (await get(`/accounting/balance-sheet?branchId=${other.id}`, both.auth).expect(200)).body;
      expect(empty).toMatchObject({ balanced: true, totals: { assets: '0.00' } });
      const consolidated = (await get('/accounting/trial-balance', both.auth).expect(200)).body;
      expect(consolidated.totals).toEqual(one.totals);
    } finally {
      await prisma.branch.update({ where: { id: other.id }, data: { active: false } });
    }
  });

  it('is closed to roles without a reading permission', async () => {
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await get('/accounting/trial-balance', cashier.auth).expect(403);
    await request(app).post('/api/v1/accounting/periods/2025-06/close').set(cashier.auth).expect(403);
  });
});

describe('closing a month (CMSR-73)', () => {
  it('lists the months, closes a finished one for good and refuses entries dated in it', async () => {
    const past = plusDays(-75);
    const month = past.slice(0, 7);
    const cash = await account('1000');
    const equity = await account('3000');
    await manual('Entry before the close', past, [{ accountId: cash, debit: 100 }, { accountId: equity, credit: 100 }]).expect(201);

    const periods = (await get('/accounting/periods').expect(200)).body;
    expect(periods[0]).toMatchObject({ period: today.slice(0, 7), status: 'OPEN', closable: false });
    expect(periods.find((p: { period: string }) => p.period === month)).toMatchObject({ status: 'OPEN', closable: true });
    expect((await request(app).post(`/api/v1/accounting/periods/${today.slice(0, 7)}/close`).set(auth()).expect(422)).body.error.code).toBe('PERIOD_NOT_ENDED');

    const closed = (await request(app).post(`/api/v1/accounting/periods/${month}/close`).set(auth()).expect(200)).body;
    expect(closed).toMatchObject({ period: month, status: 'CLOSED', closedBy: expect.any(String) });
    expect((await request(app).post(`/api/v1/accounting/periods/${month}/close`).set(auth()).expect(409)).body.error.code).toBe('PERIOD_ALREADY_CLOSED');

    // A manual entry in the closed month is refused; so is reversing one that would land there (strict).
    const refused = await manual('Too late', past, [{ accountId: cash, debit: 5 }, { accountId: equity, credit: 5 }]).expect(409);
    expect(refused.body.error.code).toBe('PERIOD_CLOSED');
    // The database refuses it as well, and the close itself is final.
    await expect(
      prisma.journalEntry.create({ data: { companyId: setup.company.id, branchId: setup.hq.id, entryNo: 998_001, date: new Date(`${past}T10:00:00Z`), sourceType: 'MANUAL' } }),
    ).rejects.toThrow(/PERIOD_CLOSED/);
    await expect(prisma.fiscalPeriod.deleteMany({ where: { companyId: setup.company.id } })).rejects.toThrow(/never reopens/);

    // A business document dated in the closed month is posted today instead, with a note.
    const posted = await prisma.$transaction((tx) =>
      postEntry(tx, { companyId: setup.company.id, branchId: setup.hq.id, date: new Date(`${past}T10:00:00Z`), sourceType: 'MANUAL', memo: 'Late document', lines: [{ accountId: cash, debit: 7 }, { accountId: equity, credit: 7 }] }),
    );
    const late = await prisma.journalEntry.findUniqueOrThrow({ where: { id: posted!.id } });
    expect(toKigaliIsoDate(late.date)).toBe(today);
    expect(late.memo).toContain(`posted late: ${month} is closed`);

    // The statements still show the closed month as it was.
    const tb = (await get(`/accounting/trial-balance?from=${month}-01&asOf=${past}`).expect(200)).body;
    expect(tb.balanced).toBe(true);
  });
});
