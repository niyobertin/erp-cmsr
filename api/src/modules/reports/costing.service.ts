/**
 * Stock valuation and margin reports (CMSR-48).
 * - Valuation now = Σ StockBalance.qty × avgCost. At a past date it is read from the ledger: the last line of
 *   each item and warehouse up to the end of that Kigali day gives balanceAfter × avgCostAfter.
 * - Margin = sales excluding VAT − cost of goods sold (SalesInvoiceLine.costAmt), net of normal refunds.
 *   Only fiscal documents count: training, proforma and copies are excluded.
 */
import { Prisma } from '@prisma/client';
import {
  addDaysIso,
  kigaliDayStart,
  toKigaliIsoDate,
  type MarginQuery,
  type MarginReportDto,
  type MarginRowDto,
  type StockValuationDto,
  type StockValuationQuery,
} from '@cmsr/shared';
import { round2 } from '@cmsr/tax-engine';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';

export type ReportContext = { companyId: string; branchId: string };

type ValuationRow = {
  itemId: string;
  itemCd: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  warehouseId: string;
  warehouseName: string;
  qty: Prisma.Decimal;
  avgCost: Prisma.Decimal;
};

async function assertWarehouse(ctx: ReportContext, warehouseId?: string): Promise<void> {
  if (!warehouseId) return;
  const found = await prisma.warehouse.findFirst({ where: { id: warehouseId, branchId: ctx.branchId, companyId: ctx.companyId } });
  if (!found) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found', { field: 'warehouseId' });
}

export async function stockValuation(query: StockValuationQuery, ctx: ReportContext): Promise<StockValuationDto> {
  await assertWarehouse(ctx, query.warehouseId);
  const live = !query.asOf || query.asOf >= toKigaliIsoDate();
  const filters: Prisma.Sql[] = [
    Prisma.sql`i."companyId" = ${ctx.companyId}::uuid`,
    Prisma.sql`w."branchId" = ${ctx.branchId}::uuid`,
  ];
  if (query.warehouseId) filters.push(Prisma.sql`w."id" = ${query.warehouseId}::uuid`);
  if (query.categoryId) filters.push(Prisma.sql`i."categoryId" = ${query.categoryId}::uuid`);
  const where = Prisma.join(filters, ' AND ');

  let rows: ValuationRow[];
  if (live) {
    rows = await prisma.$queryRaw<ValuationRow[]>`
      SELECT i."id"::text AS "itemId", i."itemCd", i."name", c."id"::text AS "categoryId", c."name" AS "categoryName",
             w."id"::text AS "warehouseId", w."name" AS "warehouseName", b."qty", b."avgCost"
      FROM "StockBalance" b
      JOIN "Item" i ON i."id" = b."itemId"
      JOIN "Warehouse" w ON w."id" = b."warehouseId"
      LEFT JOIN "Category" c ON c."id" = i."categoryId"
      WHERE ${where} AND b."qty" <> 0
      ORDER BY i."name", i."itemCd", w."name"`;
  } else {
    const end = kigaliDayStart(addDaysIso(query.asOf!, 1));
    rows = await prisma.$queryRaw<ValuationRow[]>`
      SELECT * FROM (
        SELECT DISTINCT ON (l."itemId", m."warehouseId")
               i."id"::text AS "itemId", i."itemCd", i."name", c."id"::text AS "categoryId", c."name" AS "categoryName",
               w."id"::text AS "warehouseId", w."name" AS "warehouseName",
               l."balanceAfter" AS "qty", l."avgCostAfter" AS "avgCost"
        FROM "StockMovementLine" l
        JOIN "StockMovement" m ON m."id" = l."movementId"
        JOIN "Item" i ON i."id" = l."itemId"
        JOIN "Warehouse" w ON w."id" = m."warehouseId"
        LEFT JOIN "Category" c ON c."id" = i."categoryId"
        WHERE ${where} AND m."occurredAt" < ${end}
        ORDER BY l."itemId", m."warehouseId", m."occurredAt" DESC, m."sarNo" DESC, l."itemSeq" DESC
      ) last
      WHERE last."qty" <> 0
      ORDER BY last."name", last."itemCd", last."warehouseName"`;
  }

  let total = new Prisma.Decimal(0);
  const data = rows.map((row) => {
    const qty = new Prisma.Decimal(row.qty);
    const avgCost = new Prisma.Decimal(row.avgCost);
    const value = round2(qty.times(avgCost));
    total = total.plus(value);
    return {
      itemId: row.itemId,
      itemCd: row.itemCd,
      name: row.name,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouseName,
      qty: qty.toFixed(3),
      avgCost: avgCost.toFixed(2),
      value: value.toFixed(2),
    };
  });
  return { asOf: live ? null : query.asOf!, rows: data, totalValue: total.toFixed(2) };
}

type MarginLine = {
  key: string | null;
  label: string;
  itemCd: string | null;
  receiptType: 'SALE' | 'REFUND';
  qty: Prisma.Decimal;
  net: Prisma.Decimal;
  cost: Prisma.Decimal;
};

const pct = (margin: Prisma.Decimal, sales: Prisma.Decimal) =>
  sales.isZero() ? null : round2(margin.dividedBy(sales).times(100)).toFixed(2);

export async function margin(query: MarginQuery, ctx: ReportContext): Promise<MarginReportDto> {
  const byCategory = query.groupBy === 'category';
  const keySql = byCategory ? Prisma.sql`c."id"::text` : Prisma.sql`l."itemId"::text`;
  const labelSql = byCategory ? Prisma.sql`COALESCE(c."name", 'Uncategorised')` : Prisma.sql`MAX(l."itemName")`;
  const itemCdSql = byCategory ? Prisma.sql`NULL::text` : Prisma.sql`MAX(l."itemCd")`;
  const groupSql = byCategory ? Prisma.sql`c."id", c."name", s."receiptType"` : Prisma.sql`l."itemId", s."receiptType"`;

  // Normal sales and normal refunds that the VSDC signed (REFUNDED = a sale later refunded, still signed).
  const lines = await prisma.$queryRaw<MarginLine[]>`
    SELECT ${keySql} AS "key", ${labelSql} AS "label", ${itemCdSql} AS "itemCd", s."receiptType"::text AS "receiptType",
           SUM(l."qty") AS "qty", SUM(l."taxableAmt" - l."taxAmt") AS "net", SUM(l."costAmt") AS "cost"
    FROM "SalesInvoiceLine" l
    JOIN "SalesInvoice" s ON s."id" = l."invoiceId"
    JOIN "Item" i ON i."id" = l."itemId"
    LEFT JOIN "Category" c ON c."id" = i."categoryId"
    WHERE s."companyId" = ${ctx.companyId}::uuid AND s."branchId" = ${ctx.branchId}::uuid
      AND s."salesType" = 'NORMAL' AND s."status" IN ('APPROVED', 'REFUNDED')
      AND s."salesDate" BETWEEN ${query.from}::date AND ${query.to}::date
    GROUP BY ${groupSql}`;

  const grouped = new Map<string, { key: string | null; label: string; itemCd: string | null; qty: Prisma.Decimal; net: Prisma.Decimal; cost: Prisma.Decimal }>();
  for (const line of lines) {
    const id = line.key ?? '__none__';
    const sign = line.receiptType === 'REFUND' ? -1 : 1;
    const row = grouped.get(id) ?? { key: line.key, label: line.label, itemCd: line.itemCd, qty: new Prisma.Decimal(0), net: new Prisma.Decimal(0), cost: new Prisma.Decimal(0) };
    row.qty = row.qty.plus(new Prisma.Decimal(line.qty).times(sign));
    row.net = row.net.plus(new Prisma.Decimal(line.net).times(sign));
    row.cost = row.cost.plus(new Prisma.Decimal(line.cost).times(sign));
    grouped.set(id, row);
  }

  let netSales = new Prisma.Decimal(0);
  let cogs = new Prisma.Decimal(0);
  const rows: MarginRowDto[] = [...grouped.values()]
    .map((row) => {
      netSales = netSales.plus(row.net);
      cogs = cogs.plus(row.cost);
      const rowMargin = row.net.minus(row.cost);
      return {
        key: row.key,
        label: row.label,
        itemCd: row.itemCd,
        qty: row.qty.toFixed(3),
        netSales: row.net.toFixed(2),
        cogs: row.cost.toFixed(2),
        margin: rowMargin.toFixed(2),
        marginPct: pct(rowMargin, row.net),
      };
    })
    .sort((a, b) => Number(b.netSales) - Number(a.netSales) || a.label.localeCompare(b.label));
  const totalMargin = netSales.minus(cogs);
  return {
    from: query.from,
    to: query.to,
    groupBy: query.groupBy,
    rows,
    totals: { netSales: netSales.toFixed(2), cogs: cogs.toFixed(2), margin: totalMargin.toFixed(2), marginPct: pct(totalMargin, netSales) },
  };
}
