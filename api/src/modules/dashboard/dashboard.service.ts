import { Prisma } from '@prisma/client';
import {
  Decimal,
  addDaysIso,
  kigaliDayStart,
  kigaliMonthRange,
  money,
  type DashboardKpi,
  type DashboardQuery,
  type DashboardSummaryDto,
} from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';

export type DashboardContext = { branchId: string };

type Range = { from: string; to: string; start: Date; end: Date };

/** Kigali days [from, to] as the UTC instants [start, end). */
function range(from: string, to: string): Range {
  return { from, to, start: kigaliDayStart(from), end: kigaliDayStart(addDaysIso(to, 1)) };
}

function daysBetween(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

const fmt = (value: Decimal.Value | null | undefined) => money(value ?? 0).toFixed(2);

function kpi(current: Decimal, previous: Decimal): DashboardKpi {
  const changePct = previous.isZero()
    ? null
    : current.minus(previous).div(previous.abs()).times(100).toDecimalPlaces(1).toFixed(1);
  return { amount: fmt(current), changePct };
}

/**
 * Real signed normal receipts in a period: NS sales and NR refunds that the VSDC approved. Training, copies, proformas and
 * failed attempts never count. Net sales = NS minus NR.
 */
const signedReceipts = (branchId: string, period: Range): Prisma.SalesInvoiceWhereInput => ({
  branchId,
  salesType: 'NORMAL',
  receiptType: { in: ['SALE', 'REFUND'] },
  status: { in: ['APPROVED', 'REFUNDED'] },
  confirmedAt: { gte: period.start, lt: period.end },
});

async function netSales(branchId: string, period: Range) {
  const [byType, costByType] = await Promise.all([
    prisma.salesInvoice.groupBy({ by: ['receiptType'], where: signedReceipts(branchId, period), _sum: { totAmt: true } }),
    prisma.$queryRaw<{ receiptType: string; cost: Prisma.Decimal | null }[]>`
      SELECT i."receiptType"::text AS "receiptType", SUM(l."costAmt") AS cost
      FROM "SalesInvoiceLine" l JOIN "SalesInvoice" i ON i.id = l."invoiceId"
      WHERE i."branchId" = ${branchId}::uuid AND i."salesType" = 'NORMAL' AND i."receiptType" IN ('SALE', 'REFUND')
        AND i.status IN ('APPROVED', 'REFUNDED') AND i."confirmedAt" >= ${period.start} AND i."confirmedAt" < ${period.end}
      GROUP BY 1`,
  ]);
  const sum = (type: string) => new Decimal(byType.find((row) => row.receiptType === type)?._sum.totAmt ?? 0);
  const cost = (type: string) => new Decimal(costByType.find((row) => row.receiptType === type)?.cost?.toString() ?? 0);
  return { sales: sum('SALE').minus(sum('REFUND')), cost: cost('SALE').minus(cost('REFUND')) };
}

async function totals(branchId: string, period: Range) {
  const [net, purchases, expenses] = await Promise.all([
    netSales(branchId, period),
    // Purchases net of returns to suppliers (CMSR-63); rejected RRA purchases (CANCELLED) do not count.
    prisma.$queryRaw<{ total: Prisma.Decimal | null }[]>`
      SELECT SUM(CASE WHEN "receiptTypeCd" = 'R' THEN -"totalAmount" ELSE "totalAmount" END) AS total
      FROM "Purchase"
      WHERE "branchId" = ${branchId}::uuid AND status <> 'CANCELLED' AND "purchasedAt" >= ${period.start} AND "purchasedAt" < ${period.end}`,
    prisma.expense.aggregate({
      where: { branchId, spentAt: { gte: period.start, lt: period.end } },
      _sum: { amount: true },
    }),
  ]);
  return {
    sales: net.sales,
    purchases: new Decimal(purchases[0]?.total?.toString() ?? 0),
    // Gross profit = net sales minus the cost of the goods sold (cost of refunded goods comes back).
    grossProfit: net.sales.minus(net.cost),
    expenses: new Decimal(expenses._sum.amount ?? 0),
  };
}

type DayTotal = { day: string; total: Prisma.Decimal };

async function dailyTotals(branchId: string, period: Range) {
  const [sales, purchases] = await Promise.all([
    prisma.$queryRaw<DayTotal[]>`
      SELECT to_char("confirmedAt" AT TIME ZONE 'Africa/Kigali', 'YYYY-MM-DD') AS day,
             SUM(CASE WHEN "receiptType" = 'REFUND' THEN -"totAmt" ELSE "totAmt" END) AS total
      FROM "SalesInvoice"
      WHERE "branchId" = ${branchId}::uuid AND "salesType" = 'NORMAL' AND "receiptType" IN ('SALE', 'REFUND')
        AND status IN ('APPROVED', 'REFUNDED') AND "confirmedAt" >= ${period.start} AND "confirmedAt" < ${period.end}
      GROUP BY 1`,
    prisma.$queryRaw<DayTotal[]>`
      SELECT to_char("purchasedAt" AT TIME ZONE 'Africa/Kigali', 'YYYY-MM-DD') AS day,
             SUM(CASE WHEN "receiptTypeCd" = 'R' THEN -"totalAmount" ELSE "totalAmount" END) AS total
      FROM "Purchase"
      WHERE "branchId" = ${branchId}::uuid AND status <> 'CANCELLED' AND "purchasedAt" >= ${period.start} AND "purchasedAt" < ${period.end}
      GROUP BY 1`,
  ]);
  const salesByDay = new Map(sales.map((row) => [row.day, row.total]));
  const purchasesByDay = new Map(purchases.map((row) => [row.day, row.total]));
  return Array.from({ length: daysBetween(period.from, period.to) }, (_, i) => {
    const date = addDaysIso(period.from, i);
    return { date, sales: fmt(salesByDay.get(date)), purchases: fmt(purchasesByDay.get(date)) };
  });
}

async function cash(branchId: string) {
  const rows = await prisma.cashAccount.groupBy({
    by: ['kind'],
    where: { branchId, active: true },
    _sum: { balance: true },
  });
  const sum = (kind: string) =>
    new Decimal(rows.find((row) => row.kind === kind)?._sum.balance ?? 0);
  const onHand = sum('CASH');
  const bank = sum('BANK');
  return { total: fmt(onHand.plus(bank)), cashOnHand: fmt(onHand), bank: fmt(bank) };
}

/** Real stock: active goods (services have no stock) and their balances in this branch's warehouses. */
export async function inventory(branchId: string) {
  const [row] = await prisma.$queryRaw<
    { total: bigint; out: bigint; low: bigint; value: Prisma.Decimal | null }[]
  >`
    WITH branch AS (SELECT "companyId" FROM "Branch" WHERE id = ${branchId}::uuid),
    stock AS (
      SELECT i.id, i."safetyQty",
             COALESCE(SUM(b.qty), 0) AS qty,
             COALESCE(SUM(GREATEST(b.qty, 0) * b."avgCost"), 0) AS value
      FROM "Item" i
      LEFT JOIN "StockBalance" b ON b."itemId" = i.id
        AND b."warehouseId" IN (SELECT id FROM "Warehouse" WHERE "branchId" = ${branchId}::uuid)
      WHERE i."companyId" = (SELECT "companyId" FROM branch) AND i.active = true AND i."itemTyCd" <> 'SERVICE'
      GROUP BY i.id, i."safetyQty")
    SELECT COUNT(*) AS total,
           COUNT(*) FILTER (WHERE qty <= 0) AS out,
           COUNT(*) FILTER (WHERE qty > 0 AND "safetyQty" IS NOT NULL AND qty < "safetyQty") AS low,
           SUM(value) AS value
    FROM stock`;
  return {
    totalItems: Number(row?.total ?? 0),
    lowStock: Number(row?.low ?? 0),
    outOfStock: Number(row?.out ?? 0),
    stockValue: fmt(row?.value),
  };
}

const RECENT = 5;

async function recentTransactions(
  branchId: string,
): Promise<DashboardSummaryDto['recentTransactions']> {
  const [signed, purchases, expenses] = await Promise.all([
    prisma.salesInvoice.findMany({
      where: {
        branchId,
        salesType: 'NORMAL',
        receiptType: { in: ['SALE', 'REFUND'] },
        status: { in: ['APPROVED', 'REFUNDED'] },
        confirmedAt: { not: null },
      },
      orderBy: { confirmedAt: 'desc' },
      take: RECENT,
      select: { id: true, invcNo: true, receiptType: true, custName: true, totAmt: true, confirmedAt: true },
    }),
    prisma.purchase.findMany({
      where: { branchId, status: { not: 'CANCELLED' } },
      orderBy: { purchasedAt: 'desc' },
      take: RECENT,
    }),
    prisma.expense.findMany({ where: { branchId }, orderBy: { spentAt: 'desc' }, take: RECENT }),
  ]);
  return [
    ...signed.map((s) => ({
      id: s.id,
      type: 'SALE' as const,
      reference: `${s.receiptType === 'REFUND' ? 'NR' : 'NS'} ${s.invcNo}`,
      description: s.custName ?? '',
      amount: fmt(s.receiptType === 'REFUND' ? new Decimal(s.totAmt.toString()).negated() : s.totAmt),
      at: s.confirmedAt!,
    })),
    ...purchases.map((p) => ({
      id: p.id,
      type: 'PURCHASE' as const,
      reference: p.receiptTypeCd === 'R' ? `Return ${p.purchaseNo}` : p.purchaseNo,
      description: p.supplierName,
      amount: p.receiptTypeCd === 'R' ? fmt(new Decimal(p.totalAmount.toString()).negated()) : fmt(p.totalAmount),
      at: p.purchasedAt,
    })),
    ...expenses.map((e) => ({
      id: e.id,
      type: 'EXPENSE' as const,
      reference: e.expenseNo,
      description: e.description,
      amount: fmt(e.amount),
      at: e.spentAt,
    })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, RECENT)
    .map((tx) => ({ ...tx, at: tx.at.toISOString() }));
}

/** Figures for the back-office dashboard, for the caller's branch only (branchScope). */
export async function getSummary(
  query: DashboardQuery,
  ctx: DashboardContext,
): Promise<DashboardSummaryDto> {
  const month = kigaliMonthRange();
  const from = query.from ?? month.from;
  const to = query.to ?? month.to;
  const length = daysBetween(from, to);
  const current = range(from, to);
  const previous = range(addDaysIso(from, -length), addDaysIso(from, -1));

  const [now, before, performance, cashSummary, stock, recent] = await Promise.all([
    totals(ctx.branchId, current),
    totals(ctx.branchId, previous),
    dailyTotals(ctx.branchId, current),
    cash(ctx.branchId),
    inventory(ctx.branchId),
    recentTransactions(ctx.branchId),
  ]);

  return {
    period: { from, to },
    kpis: {
      sales: kpi(now.sales, before.sales),
      purchases: kpi(now.purchases, before.purchases),
      grossProfit: kpi(now.grossProfit, before.grossProfit),
      expenses: kpi(now.expenses, before.expenses),
    },
    performance,
    cash: cashSummary,
    inventory: stock,
    recentTransactions: recent,
  };
}
