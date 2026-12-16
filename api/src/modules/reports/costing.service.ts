/**
 * Stock valuation and margin reports (CMSR-48).
 * - Valuation now = Σ StockBalance.qty × avgCost. At a past date it is read from the ledger: the last line of
 *   each item and warehouse up to the end of that Kigali day gives balanceAfter × avgCostAfter.
 * - Margin = sales excluding VAT − cost of goods sold (SalesInvoiceLine.costAmt), net of normal refunds.
 *   Only fiscal documents count: training, proforma and copies are excluded.
 */
import { Prisma } from '@prisma/client';
import {
  stockDirection,
  addDaysIso,
  kigaliDayStart,
  toKigaliIsoDate,
  type MarginQuery,
  type PluQuery,
  type PluReportDto,
  type PluRowDto,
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

/* ---------- PLU report (CMSR-77, RRA #24, CIS 21, Test T21) ---------- */
type PluLine = {
  itemId: string;
  itemCd: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  gross: Prisma.Decimal;
  minPrice: Prisma.Decimal;
  maxPrice: Prisma.Decimal;
  taxTyCd: string;
  taxRate: Prisma.Decimal | null;
  isService: boolean;
  receiptType: 'SALE' | 'REFUND';
  qty: Prisma.Decimal;
  amount: Prisma.Decimal;
};

/**
 * Per item (or category): quantity and VAT-inclusive amount of the signed normal sales net of normal refunds in the
 * Kigali days from..to, the price it was sold at, its tax rate, and the stock left in the branch's warehouses at
 * the end of the interval (today's balance with the later movements taken back).
 */
export async function pluReport(query: PluQuery, ctx: ReportContext): Promise<PluReportDto> {
  const filters: Prisma.Sql[] = [
    Prisma.sql`s."companyId" = ${ctx.companyId}::uuid`,
    Prisma.sql`s."branchId" = ${ctx.branchId}::uuid`,
    Prisma.sql`s."salesType" = 'NORMAL'`,
    Prisma.sql`s."status" IN ('APPROVED', 'REFUNDED')`,
    Prisma.sql`s."salesDate" BETWEEN ${query.from}::date AND ${query.to}::date`,
  ];
  if (query.categoryId) filters.push(Prisma.sql`i."categoryId" = ${query.categoryId}::uuid`);
  const lines = await prisma.$queryRaw<PluLine[]>`
    SELECT i."id"::text AS "itemId", i."itemCd", i."name", c."id"::text AS "categoryId", c."name" AS "categoryName",
           SUM(l."qty" * l."unitPrice") AS "gross", MIN(l."unitPrice") AS "minPrice", MAX(l."unitPrice") AS "maxPrice", i."taxTyCd", tr."rate" AS "taxRate", (i."itemTyCd" = 'SERVICE') AS "isService",
           s."receiptType"::text AS "receiptType", SUM(l."qty") AS "qty", SUM(l."totalAmt") AS "amount"
    FROM "SalesInvoiceLine" l
    JOIN "SalesInvoice" s ON s."id" = l."invoiceId"
    JOIN "Item" i ON i."id" = l."itemId"
    LEFT JOIN "Category" c ON c."id" = i."categoryId"
    LEFT JOIN "TaxRate" tr ON tr."code" = i."taxTyCd"
    WHERE ${Prisma.join(filters, ' AND ')}
    GROUP BY i."id", c."id", c."name", tr."rate", s."receiptType"`;
  const stockRows = await prisma.stockBalance.groupBy({
    by: ['itemId'],
    where: { itemId: { in: [...new Set(lines.map((line) => line.itemId))] }, warehouse: { branchId: ctx.branchId } },
    _sum: { qty: true },
  });
  const stock = new Map(stockRows.map((row) => [row.itemId, new Prisma.Decimal(row._sum.qty?.toString() ?? 0)]));
  const later = await prisma.stockMovementLine.findMany({
    where: { itemId: { in: [...stock.keys()] }, movement: { branchId: ctx.branchId, occurredAt: { gte: kigaliDayStart(addDaysIso(query.to, 1)) } } },
    select: { itemId: true, qty: true, movement: { select: { sarTyCd: true } } },
  });
  for (const move of later) {
    const qty = new Prisma.Decimal(move.qty.toString());
    stock.set(move.itemId, stock.get(move.itemId)!.plus(stockDirection(move.movement.sarTyCd) === 'IN' ? qty.negated() : qty));
  }

  const zero = () => new Prisma.Decimal(0);
  type Acc = { key: string | null; itemCd: string | null; name: string; categoryName: string | null; price: { saleQty: Prisma.Decimal; saleGross: Prisma.Decimal; qty: Prisma.Decimal; gross: Prisma.Decimal; min: Prisma.Decimal; max: Prisma.Decimal } | null; taxTyCd: string | null; taxRate: Prisma.Decimal | null; sold: Prisma.Decimal; refunded: Prisma.Decimal; amount: Prisma.Decimal; stock: Prisma.Decimal | null; items: Set<string> };
  const grouped = new Map<string, Acc>();
  for (const line of lines) {
    const byCategory = query.groupBy === 'category';
    const id = byCategory ? (line.categoryId ?? '__none__') : line.itemId;
    const row: Acc = grouped.get(id) ?? {
      key: byCategory ? line.categoryId : line.itemId,
      itemCd: byCategory ? null : line.itemCd,
      name: byCategory ? (line.categoryName ?? 'Uncategorised') : line.name,
      categoryName: line.categoryName,
      price: byCategory ? null : { saleQty: zero(), saleGross: zero(), qty: zero(), gross: zero(), min: new Prisma.Decimal(line.minPrice), max: new Prisma.Decimal(line.maxPrice) },
      taxTyCd: byCategory ? null : line.taxTyCd,
      taxRate: byCategory || line.taxRate === null ? null : new Prisma.Decimal(line.taxRate),
      sold: zero(),
      refunded: zero(),
      amount: zero(),
      stock: null,
      items: new Set<string>(),
    };
    if (row.price) {
      row.price.qty = row.price.qty.plus(line.qty);
      row.price.gross = row.price.gross.plus(line.gross);
      row.price.min = Prisma.Decimal.min(row.price.min, line.minPrice);
      row.price.max = Prisma.Decimal.max(row.price.max, line.maxPrice);
      if (line.receiptType === 'SALE') {
        row.price.saleQty = row.price.saleQty.plus(line.qty);
        row.price.saleGross = row.price.saleGross.plus(line.gross);
      }
    }
    if (line.receiptType === 'REFUND') row.refunded = row.refunded.plus(line.qty);
    else row.sold = row.sold.plus(line.qty);
    row.amount = row.amount.plus(new Prisma.Decimal(line.amount).times(line.receiptType === 'REFUND' ? -1 : 1));
    // Stock counts once per item (its sale and refund rows share it) and not at all for services.
    if (!line.isService && !row.items.has(line.itemId)) {
      row.items.add(line.itemId);
      row.stock = (row.stock ?? zero()).plus(stock.get(line.itemId) ?? zero());
    }
    grouped.set(id, row);
  }
  const totals = { sold: zero(), refunded: zero(), amount: zero() };
  const rows: PluRowDto[] = [...grouped.values()]
    .map((row) => {
      totals.sold = totals.sold.plus(row.sold);
      totals.refunded = totals.refunded.plus(row.refunded);
      totals.amount = totals.amount.plus(row.amount);
      return {
        key: row.key,
        itemCd: row.itemCd,
        name: row.name,
        categoryName: row.categoryName,
        // The sales set the price; an interval with only refunds shows theirs.
        unitPrice: row.price ? (row.price.saleQty.isZero() ? row.price.gross.dividedBy(row.price.qty) : row.price.saleGross.dividedBy(row.price.saleQty)).toFixed(2) : null,
        priceVaries: row.price ? !row.price.min.equals(row.price.max) : false,
        taxTyCd: row.taxTyCd,
        taxRate: row.taxRate?.toFixed(2) ?? null,
        qtySold: row.sold.toFixed(3),
        qtyRefunded: row.refunded.toFixed(3),
        netQty: row.sold.minus(row.refunded).toFixed(3),
        amount: row.amount.toFixed(2),
        remainingStock: row.stock?.toFixed(3) ?? null,
      };
    })
    .sort((a, b) => Number(b.amount) - Number(a.amount) || a.name.localeCompare(b.name));
  return {
    from: query.from,
    to: query.to,
    groupBy: query.groupBy,
    rows,
    totals: { qtySold: totals.sold.toFixed(3), qtyRefunded: totals.refunded.toFixed(3), netQty: totals.sold.minus(totals.refunded).toFixed(3), amount: totals.amount.toFixed(2) },
  };
}
