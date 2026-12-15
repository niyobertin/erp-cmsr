import { Prisma } from '@prisma/client';
import { Decimal, addDaysIso, toKigaliIsoDate, type AttentionItem, type OverviewDto } from '@cmsr/shared';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { getRedis } from '../../lib/redis.js';
import { margin as marginReport, pluReport } from '../reports/costing.service.js';
import * as vsdcHealth from '../vsdc/vsdcHealth.service.js';
import { inventory } from './dashboard.service.js';

/**
 * Management overview of a branch (CMSR-79). Every figure comes from the same documents and the same filters as the
 * report it summarises (signed normal receipts by salesDate; training, copies, proformas and unsigned attempts never count
 * as sales), and the margin and top-items figures ARE the margin and PLU reports of that day, so they cannot differ.
 * Cached 60 s per branch and day; a new signed invoice bumps the branch's version and so empties the cache.
 */
export type OverviewContext = { companyId: string; branchId: string };

const d2 = (value: Decimal.Value | null | undefined) => new Decimal(value ?? 0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const SIGNED = Prisma.sql`s."status" IN ('APPROVED', 'REFUNDED')`;
const CACHE_SECONDS = 60;

const pct = (current: Decimal, previous: Decimal) => (previous.isZero() ? null : current.minus(previous).div(previous.abs()).times(100).toDecimalPlaces(1).toFixed(1));

/* ---------- cache ---------- */
const versionKey = (branchId: string) => `dash:ver:${branchId}`;
async function cacheKey(branchId: string, date: string): Promise<string | null> {
  try {
    const version = (await getRedis().get(versionKey(branchId))) ?? '0';
    return `dash:ov:${branchId}:${date}:v${version}`;
  } catch {
    return null;
  }
}
/** Called when an invoice is signed: the next overview of that branch is computed afresh. */
export async function invalidateOverview(branchId: string): Promise<void> {
  try {
    await getRedis().incr(versionKey(branchId));
  } catch (error) {
    logger.warn({ err: error }, 'dashboard cache not invalidated');
  }
}

/* ---------- pieces ---------- */
async function salesOfDays(ctx: OverviewContext, days: string[]) {
  const rows = await prisma.$queryRaw<{ day: string; receiptType: string; total: Prisma.Decimal; n: bigint }[]>`
    SELECT to_char(s."salesDate", 'YYYY-MM-DD') AS day, s."receiptType"::text AS "receiptType", SUM(s."totAmt") AS total, COUNT(*) AS n
    FROM "SalesInvoice" s
    WHERE s."branchId" = ${ctx.branchId}::uuid AND s."salesType" = 'NORMAL' AND ${SIGNED}
      AND s."salesDate" IN (${Prisma.join(days.map((day) => Prisma.sql`${day}::date`))})
    GROUP BY 1, 2`;
  const net = (day: string) =>
    rows.filter((r) => r.day === day).reduce((sum, r) => (r.receiptType === 'REFUND' ? sum.minus(r.total.toString()) : sum.plus(r.total.toString())), new Decimal(0));
  return { net, rows };
}

async function receiptCounts(ctx: OverviewContext, day: string) {
  const rows = await prisma.$queryRaw<{ salesType: string; receiptType: string; n: bigint }[]>`
    SELECT s."salesType"::text AS "salesType", s."receiptType"::text AS "receiptType", COUNT(*) AS n
    FROM "SalesInvoice" s
    WHERE s."branchId" = ${ctx.branchId}::uuid AND ${SIGNED} AND s."salesDate" = ${day}::date
    GROUP BY 1, 2`;
  const count = (salesType: string, receiptType: string) => Number(rows.find((r) => r.salesType === salesType && r.receiptType === receiptType)?.n ?? 0);
  return { NS: count('NORMAL', 'SALE'), NR: count('NORMAL', 'REFUND'), CS: count('COPY', 'SALE'), CR: count('COPY', 'REFUND'), PS: count('PROFORMA', 'SALE') + count('PROFORMA', 'REFUND'), TS: count('TRAINING', 'SALE'), TR: count('TRAINING', 'REFUND') };
}

async function hourly(ctx: OverviewContext, day: string) {
  const rows = await prisma.$queryRaw<{ hour: number; total: Prisma.Decimal }[]>`
    SELECT EXTRACT(HOUR FROM (s."confirmedAt" AT TIME ZONE 'Africa/Kigali'))::int AS hour,
           SUM(CASE WHEN s."receiptType" = 'REFUND' THEN -s."totAmt" ELSE s."totAmt" END) AS total
    FROM "SalesInvoice" s
    WHERE s."branchId" = ${ctx.branchId}::uuid AND s."salesType" = 'NORMAL' AND ${SIGNED} AND s."salesDate" = ${day}::date AND s."confirmedAt" IS NOT NULL
    GROUP BY 1`;
  const byHour = new Map(rows.map((r) => [r.hour, r.total.toString()]));
  return Array.from({ length: 24 }, (_, hour) => ({ hour, amount: d2(byHour.get(hour)) }));
}

async function payments(ctx: OverviewContext, day: string) {
  const rows = await prisma.$queryRaw<{ methodCd: string; receiptType: string; total: Prisma.Decimal }[]>`
    SELECT p."methodCd", s."receiptType"::text AS "receiptType", SUM(p."amount") AS total
    FROM "InvoicePayment" p JOIN "SalesInvoice" s ON s."id" = p."invoiceId"
    WHERE s."branchId" = ${ctx.branchId}::uuid AND s."salesType" = 'NORMAL' AND ${SIGNED} AND s."salesDate" = ${day}::date
    GROUP BY 1, 2`;
  const methods = [...new Set(rows.map((r) => r.methodCd))].sort();
  return methods.map((methodCd) => {
    const sales = new Decimal(rows.find((r) => r.methodCd === methodCd && r.receiptType === 'SALE')?.total.toString() ?? 0);
    const refunds = new Decimal(rows.find((r) => r.methodCd === methodCd && r.receiptType === 'REFUND')?.total.toString() ?? 0);
    return { methodCd, sales: d2(sales), refunds: d2(refunds), net: d2(sales.minus(refunds)) };
  });
}

async function vat(ctx: OverviewContext, day: string) {
  const [row] = await prisma.$queryRaw<Record<string, Prisma.Decimal | null>[]>`
    SELECT ${Prisma.join(['A', 'B', 'C', 'D'].flatMap((code) => [Prisma.sql`SUM(CASE WHEN s."receiptType" = 'REFUND' THEN -1 ELSE 1 END * s.${Prisma.raw(`"taxblAmt${code}"`)}) AS ${Prisma.raw(`"taxbl${code}"`)}`, Prisma.sql`SUM(CASE WHEN s."receiptType" = 'REFUND' THEN -1 ELSE 1 END * s.${Prisma.raw(`"taxAmt${code}"`)}) AS ${Prisma.raw(`"tax${code}"`)}`]))}
    FROM "SalesInvoice" s
    WHERE s."branchId" = ${ctx.branchId}::uuid AND s."salesType" = 'NORMAL' AND ${SIGNED} AND s."salesDate" = ${day}::date`;
  return ['A', 'B', 'C', 'D'].map((label) => ({ label, taxable: d2(row?.[`taxbl${label}`]?.toString()), tax: d2(row?.[`tax${label}`]?.toString()) }));
}

async function stockExtras(ctx: OverviewContext, day: string) {
  const [expiring] = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*) AS n FROM "StockBatch" b
    WHERE b."qty" > 0 AND b."expiryDate" IS NOT NULL AND b."expiryDate" <= (${day}::date + 30)
      AND b."warehouseId" IN (SELECT "id" FROM "Warehouse" WHERE "branchId" = ${ctx.branchId}::uuid)`;
  return Number(expiring?.n ?? 0);
}

async function operations(ctx: OverviewContext) {
  const deviceId = await vsdcHealth.branchDeviceId(ctx.branchId);
  const [health, outboxRows, lastZ] = await Promise.all([
    deviceId ? vsdcHealth.status(deviceId) : Promise.resolve(null),
    prisma.outbox.groupBy({ by: ['status'], where: { branchId: ctx.branchId, status: { in: ['PENDING', 'FAILED', 'DEAD'] } }, _count: { _all: true } }),
    prisma.zReport.findFirst({ where: { branchId: ctx.branchId }, orderBy: { reportNo: 'desc' }, select: { reportNo: true, periodTo: true } }),
  ]);
  const out = (status: string) => outboxRows.find((row) => row.status === status)?._count._all ?? 0;
  return { health, outbox: { pending: out('PENDING'), failed: out('FAILED'), dead: out('DEAD') }, lastZ };
}

async function receivablesPayables(ctx: OverviewContext, day: string) {
  const weekEnd = addDaysIso(day, 7);
  const receivables = await prisma.salesInvoice.findMany({
    where: { branchId: ctx.branchId, salesType: 'NORMAL', receiptType: 'SALE', status: { in: ['APPROVED', 'REFUNDED'] }, openBalance: { gt: 0 }, dueDate: { not: null, lte: new Date(`${weekEnd}T00:00:00Z`) } },
    select: { openBalance: true, dueDate: true },
  });
  const purchases = await prisma.purchase.findMany({
    where: { branchId: ctx.branchId, receiptTypeCd: 'P', status: 'APPROVED', openBalance: { gt: 0 } },
    select: { openBalance: true, purchasedAt: true, supplierId: true },
  });
  const terms = new Map((await prisma.supplier.findMany({ where: { id: { in: [...new Set(purchases.map((p) => p.supplierId).filter((id): id is string => Boolean(id)))] } }, select: { id: true, paymentTermDays: true } })).map((s) => [s.id, s.paymentTermDays]));
  const payablesDue = purchases.filter((p) => addDaysIso(toKigaliIsoDate(p.purchasedAt), p.supplierId ? (terms.get(p.supplierId) ?? 0) : 0) <= weekEnd);
  const sum = (rows: { openBalance: Prisma.Decimal }[]) => rows.reduce((total, row) => total.plus(row.openBalance.toString()), new Decimal(0));
  const overdue = receivables.filter((r) => r.dueDate && r.dueDate.toISOString().slice(0, 10) < day);
  return {
    receivablesDue: { count: receivables.length, amount: d2(sum(receivables)), overdueAmount: d2(sum(overdue)) },
    overdueCount: overdue.length,
    payablesDue: { count: payablesDue.length, amount: d2(sum(payablesDue)) },
  };
}

/* ---------- the overview ---------- */
async function compute(ctx: OverviewContext, date: string): Promise<OverviewDto> {
  const yesterday = addDaysIso(date, -1);
  const lastWeek = addDaysIso(date, -7);
  const [days, counts, byHour, methods, vatRows, stock, expiringSoon, ops, due, marginTotals, plu] = await Promise.all([
    salesOfDays(ctx, [date, yesterday, lastWeek]),
    receiptCounts(ctx, date),
    hourly(ctx, date),
    payments(ctx, date),
    vat(ctx, date),
    inventory(ctx.branchId),
    stockExtras(ctx, date),
    operations(ctx),
    receivablesPayables(ctx, date),
    marginReport({ from: date, to: date, groupBy: 'item' }, ctx),
    pluReport({ from: date, to: date, groupBy: 'item', format: 'json' }, ctx),
  ]);
  const today = days.net(date);
  const nsRows = days.rows.filter((r) => r.day === date && r.receiptType === 'SALE');
  const nsTotal = nsRows.reduce((sum, r) => sum.plus(r.total.toString()), new Decimal(0));
  const margins = new Map(marginTotals.rows.map((row) => [row.key, row]));
  const topItems = [...plu.rows]
    .sort((a, b) => Number(b.amount) - Number(a.amount))
    .slice(0, 10)
    .map((row) => ({ itemId: row.key, itemCd: row.itemCd, name: row.name, qty: row.netQty, amount: row.amount, margin: margins.get(row.key)?.margin ?? '0.00' }));

  const health = ops.health;
  const lastZDay = ops.lastZ ? toKigaliIsoDate(ops.lastZ.periodTo) : null;
  // A Z is missing when there were receipts since the last one and the last one is older than yesterday.
  const hasReceiptsSinceZ = ops.lastZ ? (await prisma.salesInvoice.count({ where: { branchId: ctx.branchId, status: { in: ['APPROVED', 'REFUNDED'] }, confirmedAt: { gt: ops.lastZ.periodTo } } })) > 0 : (await prisma.salesInvoice.count({ where: { branchId: ctx.branchId, status: { in: ['APPROVED', 'REFUNDED'] } } })) > 0;
  const missingZ = date >= toKigaliIsoDate(new Date()) && hasReceiptsSinceZ && (lastZDay === null || lastZDay < yesterday);

  const attention: AttentionItem[] = [];
  if (health?.status === 'BLOCKED') attention.push({ code: 'VSDC_BLOCKED', severity: 'critical', count: 1, link: '/settings/rra-sync-queue' });
  else if (health?.status === 'DEGRADED') attention.push({ code: 'VSDC_DEGRADED', severity: 'warning', count: 1, link: '/settings/rra-sync-queue' });
  if (health?.offlineWarning) attention.push({ code: 'OFFLINE_WARNING', severity: health.salesBlockedReason ? 'critical' : 'warning', count: 1, link: '/settings/rra-sync-queue' });
  if (ops.outbox.dead > 0) attention.push({ code: 'OUTBOX_DEAD', severity: 'critical', count: ops.outbox.dead, link: '/settings/rra-sync-queue' });
  if (ops.outbox.pending + ops.outbox.failed > 25) attention.push({ code: 'OUTBOX_PENDING', severity: 'warning', count: ops.outbox.pending + ops.outbox.failed, link: '/settings/rra-sync-queue' });
  if (stock.outOfStock > 0) attention.push({ code: 'OUT_OF_STOCK', severity: 'warning', count: stock.outOfStock, link: '/inventory/balances' });
  if (stock.lowStock > 0) attention.push({ code: 'LOW_STOCK', severity: 'warning', count: stock.lowStock, link: '/inventory/low' });
  if (expiringSoon > 0) attention.push({ code: 'EXPIRING', severity: 'warning', count: expiringSoon, link: '/inventory/expiry' });
  if (missingZ) attention.push({ code: 'MISSING_Z', severity: 'warning', count: 1, link: '/reports/daily' });
  if (due.overdueCount > 0) attention.push({ code: 'RECEIVABLES_OVERDUE', severity: 'warning', count: due.overdueCount, amount: due.receivablesDue.overdueAmount, link: '/accounting/ar-ageing' });
  if (due.payablesDue.count > 0) attention.push({ code: 'PAYABLES_DUE', severity: 'warning', count: due.payablesDue.count, amount: due.payablesDue.amount, link: '/accounting/ap-ageing' });

  return {
    branchId: ctx.branchId,
    date,
    generatedAt: new Date().toISOString(),
    sales: {
      today: d2(today),
      yesterday: d2(days.net(yesterday)),
      lastWeek: d2(days.net(lastWeek)),
      changeVsYesterdayPct: pct(today, days.net(yesterday)),
      changeVsLastWeekPct: pct(today, days.net(lastWeek)),
    },
    receipts: counts,
    averageBasket: counts.NS > 0 ? d2(nsTotal.div(counts.NS)) : null,
    margin: marginTotals.totals,
    salesByHour: byHour,
    paymentsByMethod: methods,
    vatByLabel: vatRows,
    topItems,
    stock: { lowStock: stock.lowStock, outOfStock: stock.outOfStock, expiringSoon },
    vsdc: health
      ? { status: health.status, lastOkAt: health.lastOkAt, hoursSinceRraContact: health.hoursSinceRraContact ?? null, offlineWarning: health.offlineWarning ?? false, salesBlockedReason: health.salesBlockedReason ?? null }
      : null,
    outbox: ops.outbox,
    lastZ: ops.lastZ ? { reportNo: ops.lastZ.reportNo, at: ops.lastZ.periodTo.toISOString() } : null,
    missingZ,
    receivablesDue: due.receivablesDue,
    payablesDue: due.payablesDue,
    attention,
  };
}

export async function getOverview(date: string | undefined, ctx: OverviewContext): Promise<OverviewDto> {
  const day = date ?? toKigaliIsoDate(new Date());
  const key = await cacheKey(ctx.branchId, day);
  if (key) {
    try {
      const hit = await getRedis().get(key);
      if (hit) return JSON.parse(hit) as OverviewDto;
    } catch {
      /* no cache: compute */
    }
  }
  const overview = await compute(ctx, day);
  if (key) {
    try {
      await getRedis().set(key, JSON.stringify(overview), 'EX', CACHE_SECONDS);
    } catch {
      /* not cached */
    }
  }
  return overview;
}

