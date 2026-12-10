import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { seedDemoBusiness } from '../../scripts/demoBusiness.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { createDraftInvoice } from '../../test/salesFixtures.js';

const app = createApp();
let branchA: string;
let branchB: string;
let companyA: string;
let manager: Record<string, string>;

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
  await prisma.dashboardSale.createMany({
    data: [
      {
        ...base,
        invoiceNo: 'INV-1',
        customerName: 'ABC Ltd',
        totalAmount: '1000.00',
        costAmount: '600.00',
        issuedAt: new Date('2026-11-10T08:00:00Z'),
      },
      {
        ...base,
        invoiceNo: 'INV-2',
        customerName: 'Walk-in',
        totalAmount: '500.50',
        costAmount: '300.00',
        issuedAt: new Date('2026-11-10T21:30:00Z'),
      },
      {
        ...base,
        invoiceNo: 'INV-0',
        customerName: 'Old',
        totalAmount: '800.00',
        costAmount: '500.00',
        issuedAt: new Date('2026-10-15T08:00:00Z'),
      },
      {
        ...base,
        invoiceNo: 'INV-F',
        customerName: 'Failed',
        totalAmount: '9999.00',
        status: 'FAILED',
        issuedAt: new Date('2026-11-12T08:00:00Z'),
      },
    ],
  });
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
  await prisma.branchStockItem.createMany({
    data: [
      {
        ...base,
        code: 'A',
        name: 'In stock',
        costPrice: '10.00',
        salePrice: '15.00',
        quantity: '50',
        reorderLevel: '10',
      },
      {
        ...base,
        code: 'B',
        name: 'Low',
        costPrice: '20.00',
        salePrice: '25.00',
        quantity: '5',
        reorderLevel: '10',
      },
      {
        ...base,
        code: 'C',
        name: 'Out',
        costPrice: '30.00',
        salePrice: '35.00',
        quantity: '0',
        reorderLevel: '10',
      },
    ],
  });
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
    // FAILED and TRAINING invoices never count; INV-0 is in the previous period.
    expect(body.kpis.sales).toEqual({ amount: '1500.50', changePct: '87.6' });
    expect(body.kpis.grossProfit).toEqual({ amount: '600.50', changePct: '100.2' });
    expect(body.kpis.purchases).toEqual({ amount: '700.00', changePct: null });
    expect(body.kpis.expenses.amount).toBe('150.00');
    expect(body.performance).toHaveLength(30);
    // 21:30 UTC on the 10th is 23:30 in Kigali: still the 10th.
    expect(body.performance.find((p: { date: string }) => p.date === '2026-11-10').sales).toBe(
      '1500.50',
    );
    expect(body.cash).toEqual({ total: '500.25', cashOnHand: '200.00', bank: '300.25' });
    expect(body.inventory).toEqual({
      totalItems: 3,
      lowStock: 1,
      outOfStock: 1,
      stockValue: '600.00',
    });
    expect(body.recentTransactions[0]).toMatchObject({ type: 'EXPENSE', reference: 'EXP-1' });
    expect(body.recentTransactions.map((t: { reference: string }) => t.reference)).not.toContain(
      'INV-F',
    );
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
