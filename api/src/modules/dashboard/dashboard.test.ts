import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { seedDemoBusiness } from '../../scripts/demoBusiness.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createDraftInvoice, createSaleItem } from '../../test/salesFixtures.js';

const app = createApp();
let branchA: string;
let branchB: string;
let companyA: string;
let manager: Record<string, string>;
let failedNo: number;

beforeAll(async () => {
  const a = await createTestCompany();
  const b = await createTestCompany();
  companyA = a.company.id;
  branchA = a.hq.id;
  branchB = b.hq.id;
  const device = await prisma.device.create({
    data: {
      branchId: branchA,
      deviceSerial: `dashboard-${companyA}`,
      vsdcBaseUrl: 'http://localhost:8089',
    },
  });
  manager = (
    await createTestUser({ roleId: a.roles.Manager, companyId: companyA, branchIds: [branchA] })
  ).auth;
  const trainingInvoice = await createDraftInvoice({
    companyId: companyA,
    branchId: branchA,
    deviceId: device.id,
    userId: a.admin.user.id,
  });
  await prisma.salesInvoice.update({
    where: { id: trainingInvoice.id },
    data: {
      salesType: 'TRAINING',
      status: 'APPROVED',
      confirmedAt: new Date('2026-11-15T12:00:00Z'),
      totAmt: '750.00',
    },
  });

  const base = { companyId: companyA, branchId: branchA };
  const warehouseId = trainingInvoice.warehouseId;
  const goods = await createSaleItem(companyA, { name: 'Dashboard goods' });
  /** A signed receipt as the VSDC flow leaves it: totals on the invoice and the cost on its line. */
  const signed = async (input: { amount: string; cost: string; at: string; receiptType?: 'SALE' | 'REFUND'; status?: 'APPROVED' | 'FAILED' }) => {
    const invoice = await createDraftInvoice({ companyId: companyA, branchId: branchA, deviceId: device.id, userId: a.admin.user.id });
    await prisma.salesInvoice.update({
      where: { id: invoice.id },
      data: { receiptType: input.receiptType ?? 'SALE', status: input.status ?? 'APPROVED', confirmedAt: new Date(input.at), totAmt: input.amount },
    });
    await prisma.salesInvoiceLine.create({
      data: {
        invoiceId: invoice.id, itemSeq: 1, itemId: goods.id, itemCd: goods.itemCd, itemClsCd: goods.itemClsCd, itemName: goods.name,
        pkgUnitCd: 'NT', pkg: '1', qtyUnitCd: 'U', qty: '1', unitPrice: input.amount, supplyAmt: input.amount, taxTyCd: 'B',
        taxableAmt: input.amount, taxAmt: '0', totalAmt: input.amount, costAmt: input.cost,
      },
    });
    return invoice;
  };
  await signed({ amount: '1000.00', cost: '600.00', at: '2026-11-10T08:00:00Z' });
  await signed({ amount: '500.50', cost: '300.00', at: '2026-11-10T21:30:00Z' });
  await signed({ amount: '800.00', cost: '500.00', at: '2026-10-15T08:00:00Z' });
  await signed({ amount: '9999.00', cost: '0', at: '2026-11-12T08:00:00Z', status: 'FAILED' });
  await signed({ amount: '100.50', cost: '60.00', at: '2026-11-12T07:00:00Z', receiptType: 'REFUND' });
  // Fake history in the old placeholder table must never reach the dashboard.
  await prisma.dashboardSale.create({
    data: { ...base, invoiceNo: 'FAKE-1', customerName: 'Fake', totalAmount: '5000000.00', costAmount: '1.00', issuedAt: new Date('2026-11-10T08:00:00Z') },
  });
  failedNo = (await prisma.salesInvoice.findFirstOrThrow({ where: { branchId: branchA, status: 'FAILED' } })).invcNo;
  await prisma.purchase.create({
    data: {
      ...base,
      purchaseNo: 'PO-1',
      supplierName: 'Kivu Suppliers',
      totalAmount: '700.00',
      purchasedAt: new Date('2026-11-11T07:00:00Z'),
    },
  });
  await prisma.expense.create({
    data: {
      ...base,
      expenseNo: 'EXP-1',
      description: 'Office Rent',
      amount: '150.00',
      spentAt: new Date('2026-11-12T09:00:00Z'),
    },
  });
  await prisma.cashAccount.createMany({
    data: [
      { ...base, name: 'Cash drawer', kind: 'CASH', balance: '200.00' },
      { ...base, name: 'Bank', kind: 'BANK', balance: '300.25' },
    ],
  });
  const stockItem = async (name: string, qty: string, avgCost: string, extra: Record<string, unknown> = {}) => {
    const item = await createSaleItem(companyA, { name, safetyQty: '10', ...extra });
    await prisma.stockBalance.create({ data: { itemId: item.id, warehouseId, qty, avgCost } });
  };
  await stockItem('In stock', '50', '10.00');
  await stockItem('Low', '5', '20.00');
  await stockItem('Out', '0', '30.00');
  await stockItem('A service', '0', '0.00', { itemTyCd: 'SERVICE', safetyQty: null });
});
afterAll(() => prisma.$disconnect());

describe('GET /api/v1/dashboard/summary', () => {
  it('sums the period in Kigali days and compares with the previous period', async () => {
    const res = await request(app)
      .get('/api/v1/dashboard/summary?from=2026-11-01&to=2026-11-30')
      .set(manager)
      .set('x-branch-id', branchA)
      .expect(200);
    const body = res.body;
    expect(body.period).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    // Real signed receipts only, net of the refund: FAILED and TRAINING invoices and the fake placeholder rows never count.
    expect(body.kpis.sales).toEqual({ amount: '1400.00', changePct: '75.0' });
    expect(body.kpis.grossProfit).toEqual({ amount: '560.00', changePct: '86.7' });
    expect(body.kpis.purchases).toEqual({ amount: '700.00', changePct: null });
    expect(body.kpis.expenses.amount).toBe('150.00');
    expect(body.performance).toHaveLength(30);
    // 21:30 UTC on the 10th is 23:30 in Kigali: still the 10th.
    expect(body.performance.find((p: { date: string }) => p.date === '2026-11-10').sales).toBe(
      '1500.50',
    );
    expect(body.cash).toEqual({ total: '500.25', cashOnHand: '200.00', bank: '300.25' });
    expect(body.inventory).toEqual({
      // 'Dashboard goods' was never stocked, so it counts as out of stock; the service has no stock and is left out.
      totalItems: 4,
      lowStock: 1,
      outOfStock: 2,
      stockValue: '600.00',
    });
    expect(body.recentTransactions[0]).toMatchObject({ type: 'EXPENSE', reference: 'EXP-1' });
    const references = body.recentTransactions.map((t: { reference: string }) => t.reference);
    expect(references).not.toContain(`NS ${failedNo}`);
    expect(references).not.toContain('FAKE-1');
    expect(body.recentTransactions.find((t: { type: string; amount: string }) => t.type === 'SALE' && t.amount === '-100.50')).toMatchObject({ reference: expect.stringMatching(/^NR /) });
  });

  it('never shows another company’s branch and is closed to the Cashier', async () => {
    await request(app)
      .get('/api/v1/dashboard/summary')
      .set(manager)
      .set('x-branch-id', branchB)
      .expect(403);
    const cashier = await createTestUser({
      roleId: (
        await prisma.role.findFirstOrThrow({ where: { companyId: companyA, name: 'Cashier' } })
      ).id,
      companyId: companyA,
      branchIds: [branchA],
    });
    await request(app)
      .get('/api/v1/dashboard/summary')
      .set(cashier.auth)
      .set('x-branch-id', branchA)
      .expect(403);
  });

  it('rejects half a period', async () => {
    await request(app)
      .get('/api/v1/dashboard/summary?from=2026-11-01')
      .set(manager)
      .set('x-branch-id', branchA)
      .expect(400);
  });
});

describe('demo business seed', () => {
  it('fills an empty branch once and is skipped afterwards', async () => {
    const other = await createTestCompany();
    const target = { companyId: other.company.id, branchId: other.hq.id };
    const now = new Date('2026-11-20T10:00:00Z');
    expect(await seedDemoBusiness(prisma, target, { now })).toBe('seeded');
    expect(await seedDemoBusiness(prisma, target, { now })).toBe('skipped');
    expect(
      await prisma.dashboardSale.count({ where: { branchId: other.hq.id, issuedAt: { gt: now } } }),
    ).toBe(0);
    expect(await prisma.branchStockItem.count({ where: { branchId: other.hq.id } })).toBeGreaterThan(0);
    expect(await seedDemoBusiness(prisma, target, { now, reset: true })).toBe('seeded');
  });
});

describe('dashboard purchases (CMSR-63)', () => {
  it('counts purchases net of returns and leaves out rejected RRA purchases', async () => {
    const company = await createTestCompany('NET PURCHASES LTD');
    const user = await createTestUser({ role: 'Manager', branchIds: [company.hq.id] });
    const now = new Date();
    const base = { companyId: company.company.id, branchId: company.hq.id, supplierName: 'Supplier', purchasedAt: now };
    await prisma.purchase.create({ data: { ...base, purchaseNo: 'N1', totalAmount: '1000.00' } });
    await prisma.purchase.create({ data: { ...base, purchaseNo: 'N2', totalAmount: '300.00', receiptTypeCd: 'R', status: 'REFUNDED' } });
    await prisma.purchase.create({ data: { ...base, purchaseNo: 'N3', totalAmount: '500.00', status: 'CANCELLED' } });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kigali' }).format(now);
    const summary = await request(app).get(`/api/v1/dashboard/summary?from=${today}&to=${today}`).set(user.auth).set('x-branch-id', company.hq.id).expect(200);
    expect(summary.body.kpis.purchases.amount).toBe('700.00');
    expect(summary.body.performance.at(-1).purchases).toBe('700.00');
    const refs = summary.body.recentTransactions.filter((row: { type: string }) => row.type === 'PURCHASE').map((row: { reference: string; amount: string }) => `${row.reference} ${row.amount}`).sort();
    expect(refs).toEqual(['N1 1000.00', 'Return N2 -300.00']);
  });
});
