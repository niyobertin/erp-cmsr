import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { POSTING_RULES } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';
import { accountingHook } from './accounting.hooks.js';
import { backfillLedger } from './backfill.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
let counter = 0;

const sign = () => () => {
  counter += 1;
  return vsdcOk({ rcptNo: counter, intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: counter, vsdcRcptPbctDate: '20260709120305', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
};
const sale = (payments: { methodCd: string; amount: string }[], extra: Record<string, unknown> = {}, qty = 2) =>
  request(app).post('/api/v1/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty }], payments, ...extra });
const entries = async (sourceType: string, sourceId: string) =>
  prisma.journalEntry.findMany({ where: { companyId: setup.company.id, sourceType: sourceType as 'SALE', sourceId }, include: { lines: { include: { account: true } } } });
/** debit/credit of one account code inside an entry. */
const side = (entry: Awaited<ReturnType<typeof entries>>[number], code: string) => {
  const rows = entry.lines.filter((line) => line.account.code === code);
  return { debit: rows.reduce((s, l) => s + Number(l.debit), 0), credit: rows.reduce((s, l) => s + Number(l.credit), 0) };
};
const totals = (entry: Awaited<ReturnType<typeof entries>>[number]) => ({
  debit: entry.lines.reduce((s, l) => s + Number(l.debit), 0),
  credit: entry.lines.reduce((s, l) => s + Number(l.credit), 0),
});

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  setup = await createCompanyWithDevice(vsdc.url, 'LEDGER LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005' } });
  item = await createSaleItem(setup.company.id, { name: 'Flour 50kg', defaultPrice: '10000', costPrice: '6000' });
  await stockIn(setup, [{ itemId: item.id, qty: 1000 }]);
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

describe('chart of accounts (CMSR-71)', () => {
  it('creates the default chart and posting rules on first use and adds accounts without deleting any', async () => {
    const list = await request(app).get('/api/v1/accounts').set(setup.admin.auth).expect(200);
    const codes = list.body.map((a: { code: string }) => a.code);
    expect(codes).toEqual(expect.arrayContaining(['1000', '1100', '1200', '1300', '1400', '2000', '2100', '3000', '4000', '5000', '6000', '6100']));
    expect((await request(app).get('/api/v1/posting-rules').set(setup.admin.auth).expect(200)).body).toHaveLength(POSTING_RULES.length);

    const created = await request(app).post('/api/v1/accounts').set(setup.admin.auth).send({ code: '6900', name: 'Rent', type: 'EXPENSE' }).expect(201);
    await request(app).post('/api/v1/accounts').set(setup.admin.auth).send({ code: '6900', name: 'Rent again', type: 'EXPENSE' }).expect(409);
    const off = await request(app).patch(`/api/v1/accounts/${created.body.id}`).set(setup.admin.auth).send({ active: false }).expect(200);
    expect(off.body.active).toBe(false);
    // An account a rule points at stays active.
    const sales = list.body.find((a: { code: string }) => a.code === '4000');
    await request(app).patch(`/api/v1/accounts/${sales.id}`).set(setup.admin.auth).send({ active: false }).expect(409);
  });

  it('is closed to roles without accounting.manage', async () => {
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/accounts').set(cashier.auth).expect(403);
    await request(app).post('/api/v1/journal-entries').set(cashier.auth).send({}).expect(403);
  });
});

describe('automatic postings (CMSR-71)', () => {
  it('a cash sale posts Dr Cash / Cr Sales + VAT payable and Dr COGS / Cr Inventory, balanced', async () => {
    const res = await sale([{ methodCd: '01', amount: '20000' }]).expect(201);
    const found = await entries('SALE', res.body.invoice.id);
    expect(found).toHaveLength(1);
    const entry = found[0]!;
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: res.body.invoice.id }, include: { lines: true } });
    const total = Number(invoice.totAmt);
    const tax = Number(invoice.totTaxAmt);
    expect(side(entry, '1000').debit).toBe(total);
    expect(side(entry, '4000').credit).toBe(total - tax);
    expect(side(entry, '2100').credit).toBe(tax);
    const cost = invoice.lines.reduce((s, l) => s + Number(l.costAmt), 0);
    expect(cost).toBeGreaterThan(0);
    expect(side(entry, '5000').debit).toBe(cost);
    expect(side(entry, '1300').credit).toBe(cost);
    expect(totals(entry).debit).toBe(totals(entry).credit);
  });

  it('a credit sale debits accounts receivable, mobile money goes to bank and mobile money', async () => {
    const customer = await prisma.customer.create({ data: { companyId: setup.company.id, custNo: '000000771', name: 'On Credit', paymentTermDays: 30, creditLimit: '10000000' } });
    const credit = await sale([{ methodCd: '02', amount: '20000' }], { customerId: customer.id }).expect(201);
    expect(side((await entries('SALE', credit.body.invoice.id))[0]!, '1200').debit).toBe(20000);
    const momo = await sale([{ methodCd: '06', amount: '20000' }]).expect(201);
    expect(side((await entries('SALE', momo.body.invoice.id))[0]!, '1100').debit).toBe(20000);
  });

  it('a refund reverses the sale, and a customer receipt moves money from receivable to cash', async () => {
    const original = (await sale([{ methodCd: '01', amount: '20000' }]).expect(201)).body.invoice;
    const refund = await request(app)
      .post(`/api/v1/sales/invoices/${original.id}/refund`)
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ lines: [{ lineId: item.id, qty: 2 }], refundReasonCd: '01', justification: 'Customer returned the goods', recipientName: 'Walk-in', payments: [{ methodCd: '01', amount: 20000 }] })
      .expect(201);
    const entry = (await entries('REFUND', refund.body.invoice.id))[0]!;
    expect(side(entry, '1000').credit).toBe(20000);
    expect(side(entry, '4000').debit).toBeGreaterThan(0);
    expect(side(entry, '1300').debit).toBe(side(entry, '5000').credit);
    expect(totals(entry).debit).toBe(totals(entry).credit);

    const customer = await prisma.customer.create({ data: { companyId: setup.company.id, custNo: '000000772', name: 'Payer', paymentTermDays: 30, creditLimit: '10000000' } });
    const credit = (await sale([{ methodCd: '02', amount: '20000' }], { customerId: customer.id }).expect(201)).body.invoice;
    const paid = await request(app)
      .post('/api/v1/payments')
      .set(setup.admin.auth)
      .set('Idempotency-Key', randomUUID())
      .send({ partyType: 'CUSTOMER', partyId: customer.id, methodCd: '01', amount: '20000', allocations: [{ documentId: credit.id, amount: '20000' }] })
      .expect(201);
    const receipt = (await entries('PAYMENT', paid.body.id))[0]!;
    expect(side(receipt, '1000').debit).toBe(20000);
    expect(side(receipt, '1200').credit).toBe(20000);
  });

  it('purchases, returns, imports, stock adjustments and cash movements post balanced entries', async () => {
    const hq = setup.hq;
    const purchase = await prisma.purchase.create({
      data: { companyId: hq.companyId, branchId: hq.id, purchaseNo: `P-${randomUUID().slice(0, 8)}`, supplierName: 'Flour Mills', totalAmount: '11800', totTaxAmt: '1800', totTaxblAmt: '10000', purchasedAt: new Date(), paymentTypeCd: '02', openBalance: '11800' },
    });
    await prisma.$transaction((tx) => accountingHook.postPurchase(tx, purchase.id));
    const bought = (await entries('PURCHASE', purchase.id))[0]!;
    expect(side(bought, '1300').debit).toBe(10000);
    expect(side(bought, '1400').debit).toBe(1800);
    expect(side(bought, '2000').credit).toBe(11800);

    const returned = await prisma.purchase.create({
      data: { companyId: hq.companyId, branchId: hq.id, purchaseNo: `R-${randomUUID().slice(0, 8)}`, supplierName: 'Flour Mills', totalAmount: '5900', totTaxAmt: '900', totTaxblAmt: '5000', purchasedAt: new Date(), paymentTypeCd: '02', receiptTypeCd: 'R', originalPurchaseId: purchase.id },
    });
    await prisma.$transaction((tx) => accountingHook.postPurchase(tx, returned.id));
    const back = (await entries('PURCHASE', returned.id))[0]!;
    expect(side(back, '2000').debit).toBe(5900);
    expect(side(back, '1300').credit).toBe(5000);

    const imported = await prisma.importItem.create({
      data: { companyId: hq.companyId, branchId: hq.id, taskCd: '2301', dclDe: '20261201', itemSeq: 1, dclNo: 'DCL-1', hsCd: '1101', itemName: 'Wheat flour', qty: '10', statusCd: '3', landedCost: '50000' },
    });
    await prisma.$transaction((tx) => accountingHook.postImport(tx, imported.id));
    const imp = (await entries('IMPORT', imported.id))[0]!;
    expect(side(imp, '1300').debit).toBe(50000);
    expect(side(imp, '2200').credit).toBe(50000);

    const out = await request(app).post('/api/v1/stock/adjustments').set(setup.admin.auth).send({ sarTyCd: '16', reason: 'Rats ate the stock', lines: [{ itemId: item.id, qty: 2 }] }).expect(201);
    const movement = await prisma.stockAdjustment.findFirstOrThrow({ where: { id: out.body.id } });
    const lost = (await entries('STOCK', movement.movementId))[0]!;
    expect(side(lost, '6100').debit).toBeGreaterThan(0);
    expect(side(lost, '1300').credit).toBe(side(lost, '6100').debit);

    const shift = await request(app).post('/api/v1/cash/shifts').set(setup.admin.auth).send({ openingFloat: 5000 }).expect(201);
    const cashIn = await request(app).post('/api/v1/cash/movements').set(setup.admin.auth).send({ type: 'IN', amount: 2000, reason: 'Float top-up' }).expect(201);
    const till = (await entries('CASH', cashIn.body.id))[0]!;
    expect(side(till, '1000').debit).toBe(2000);
    expect(side(till, '3000').credit).toBe(2000);
    const cashOut = await request(app).post('/api/v1/cash/movements').set(setup.admin.auth).send({ type: 'OUT', amount: 500, reason: 'Taxi for delivery' }).expect(201);
    expect(side((await entries('CASH', cashOut.body.id))[0]!, '6200').debit).toBe(500);
    expect(shift.body.id).toBeTruthy();
  });

  it('never posts training, proforma or copy documents', async () => {
    const before = await prisma.journalEntry.count({ where: { companyId: setup.company.id } });
    const training = await request(app).post('/api/v1/training/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: '10000' }] });
    expect([201, 404, 422]).toContain(training.status);
    const original = (await sale([{ methodCd: '01', amount: '20000' }]).expect(201)).body.invoice;
    const afterSale = await prisma.journalEntry.count({ where: { companyId: setup.company.id } });
    expect(afterSale).toBe(before + 1);
    await request(app).post(`/api/v1/sales/invoices/${original.id}/print`).set(setup.admin.auth).send({ transport: 'BROWSER', format: 'A4' }).expect(200);
    await request(app).post(`/api/v1/sales/invoices/${original.id}/copy`).set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({}).expect(201);
    expect(await prisma.journalEntry.count({ where: { companyId: setup.company.id } })).toBe(afterSale);
  });
});

describe('manual entries, reversal and the database guard (CMSR-71)', () => {
  const account = async (code: string) => (await prisma.account.findFirstOrThrow({ where: { companyId: setup.company.id, code } })).id;

  it('posts a balanced manual entry, lists it by account and gives the account ledger a running balance', async () => {
    const cash = await account('1000');
    const equity = await account('3000');
    const res = await request(app)
      .post('/api/v1/journal-entries')
      .set(setup.admin.auth)
      .send({ date: '2026-12-01', memo: 'Owner puts in capital', lines: [{ accountId: cash, debit: 100000 }, { accountId: equity, credit: 100000 }] })
      .expect(201);
    expect(res.body).toMatchObject({ sourceType: 'MANUAL', totalDebit: '100000.00' });
    const list = await request(app).get(`/api/v1/journal-entries?accountId=${equity}&sourceType=MANUAL`).set(setup.admin.auth).expect(200);
    expect(list.body.data.map((e: { id: string }) => e.id)).toContain(res.body.id);
    const ledger = await request(app).get(`/api/v1/accounts/${equity}/ledger?from=2026-12-01&to=2026-12-31`).set(setup.admin.auth).expect(200);
    const row = ledger.body.rows.find((r: { entryNo: number }) => r.entryNo === res.body.entryNo);
    expect(row).toMatchObject({ credit: '100000.00', sourceType: 'MANUAL' });
    expect(Number(ledger.body.closing)).toBe(Number(ledger.body.opening) + ledger.body.rows.reduce((s: number, r: { credit: string; debit: string }) => s + Number(r.credit) - Number(r.debit), 0));
  });

  it('refuses an entry that does not balance, in the API and in the database', async () => {
    const cash = await account('1000');
    const equity = await account('3000');
    const res = await request(app)
      .post('/api/v1/journal-entries')
      .set(setup.admin.auth)
      .send({ date: '2026-12-01', memo: 'Does not add up', lines: [{ accountId: cash, debit: 100 }, { accountId: equity, credit: 90 }] })
      .expect(422);
    expect(res.body.error.code).toBe('ENTRY_NOT_BALANCED');
    // The same, straight at the table: the deferred trigger refuses the commit.
    await expect(
      prisma.$transaction(async (tx) => {
        const entry = await tx.journalEntry.create({ data: { companyId: setup.company.id, branchId: setup.hq.id, entryNo: 999_001, date: new Date(), sourceType: 'MANUAL' } });
        await tx.journalLine.create({ data: { entryId: entry.id, accountId: cash, debit: '10', credit: '0' } });
      }),
    ).rejects.toThrow(/does not balance/);
    await request(app).post('/api/v1/journal-entries').set(setup.admin.auth).send({ date: '2026-12-01', memo: 'Both sides', lines: [{ accountId: cash, debit: 5, credit: 5 }, { accountId: equity, credit: 0, debit: 0 }] }).expect(422);
  });

  it('keeps posted entries immutable and corrects them with one reversing entry', async () => {
    const cash = await account('1000');
    const equity = await account('3000');
    const posted = (
      await request(app).post('/api/v1/journal-entries').set(setup.admin.auth).send({ date: '2026-12-02', memo: 'Typed the wrong amount', lines: [{ accountId: cash, debit: 777 }, { accountId: equity, credit: 777 }] }).expect(201)
    ).body;
    await expect(prisma.journalLine.update({ where: { id: posted.lines[0].id }, data: { debit: '1' } })).rejects.toThrow(/append-only/);
    await expect(prisma.journalEntry.delete({ where: { id: posted.id } })).rejects.toThrow(/append-only/);

    const reversal = await request(app).post(`/api/v1/journal-entries/${posted.id}/reverse`).set(setup.admin.auth).expect(201);
    expect(reversal.body).toMatchObject({ reversesId: posted.id, totalDebit: '777.00' });
    expect(reversal.body.lines.find((l: { accountCode: string }) => l.accountCode === '1000')).toMatchObject({ debit: '0.00', credit: '777.00' });
    expect((await request(app).get(`/api/v1/journal-entries/${posted.id}`).set(setup.admin.auth).expect(200)).body.reversedById).toBe(reversal.body.id);
    expect((await request(app).post(`/api/v1/journal-entries/${posted.id}/reverse`).set(setup.admin.auth).expect(409)).body.error.code).toBe('ENTRY_ALREADY_REVERSED');
    expect((await request(app).post(`/api/v1/journal-entries/${reversal.body.id}/reverse`).set(setup.admin.auth).expect(409)).body.error.code).toBe('ENTRY_IS_REVERSAL');
  });

  it('lets a posting rule point at another account', async () => {
    const created = await request(app).post('/api/v1/accounts').set(setup.admin.auth).send({ code: '4100', name: 'Service income', type: 'INCOME' }).expect(201);
    const rules = await request(app).put('/api/v1/posting-rules').set(setup.admin.auth).send({ rules: [{ key: 'SALES', accountId: created.body.id }] }).expect(200);
    expect(rules.body.find((r: { key: string }) => r.key === 'SALES')).toMatchObject({ accountCode: '4100' });
    await request(app).put('/api/v1/posting-rules').set(setup.admin.auth).send({ rules: [{ key: 'NOPE', accountId: created.body.id }] }).expect(422);
    await request(app).put('/api/v1/posting-rules').set(setup.admin.auth).send({ rules: [{ key: 'SALES', accountId: await account('4000') }] }).expect(200);
  });
});

describe('backfill (CMSR-71)', () => {
  it('creates entries for documents approved before the ledger and is idempotent', async () => {
    const res = await sale([{ methodCd: '01', amount: '20000' }]).expect(201);
    // Pretend the ledger did not exist when this sale was signed.
    await prisma.$executeRawUnsafe(`ALTER TABLE "JournalLine" DISABLE TRIGGER "JournalLine_immutable"`);
    await prisma.$executeRawUnsafe(`ALTER TABLE "JournalEntry" DISABLE TRIGGER "JournalEntry_immutable"`);
    try {
      const entry = (await entries('SALE', res.body.invoice.id))[0]!;
      await prisma.journalLine.deleteMany({ where: { entryId: entry.id } });
      await prisma.journalEntry.delete({ where: { id: entry.id } });
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "JournalLine" ENABLE TRIGGER "JournalLine_immutable"`);
      await prisma.$executeRawUnsafe(`ALTER TABLE "JournalEntry" ENABLE TRIGGER "JournalEntry_immutable"`);
    }
    expect(await entries('SALE', res.body.invoice.id)).toHaveLength(0);
    const first = await backfillLedger(prisma, undefined, setup.company.id);
    expect(first.sales).toBeGreaterThanOrEqual(1);
    expect(await entries('SALE', res.body.invoice.id)).toHaveLength(1);
    const again = await backfillLedger(prisma, undefined, setup.company.id);
    expect(Object.values(again).reduce((a, b) => a + b, 0)).toBe(0);
  });
});
