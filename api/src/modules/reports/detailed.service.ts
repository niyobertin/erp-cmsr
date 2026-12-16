/**
 * Detailed reports (CMSR-78, RRA #25, Test T26): sales, purchases, stock movements, items, imports and the VAT summary,
 * all as one table shape so the screen, CSV, Excel and PDF show the same rows. Branch data is filtered by the active
 * branch; only signed receipts count for sales and VAT (APPROVED / REFUNDED), approved purchases for purchases and VAT.
 * Refunds and purchase returns carry negative amounts, so a column total is the net figure.
 */
import { Prisma } from '@prisma/client';
import {
  Decimal,
  addDaysIso,
  kigaliDayStart,
  stockDirection,
  toKigaliIsoDate,
  type DetailedReportKind,
  type DetailedReportQuery,
  type ReportCell,
  type ReportColumn,
  type ReportTableDto,
} from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';

export type DetailedContext = { companyId: string; branchId: string };
const LIMIT = 20_000;
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const d3 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
const left = (key: string, label: string): ReportColumn => ({ key, label, align: 'left' });
const right = (key: string, label: string): ReportColumn => ({ key, label, align: 'right' });
const day = (date: Date) => date.toISOString().slice(0, 10);
const kigaliDay = (date: Date) => toKigaliIsoDate(date);

function range(query: DetailedReportQuery): { from: string; to: string } {
  const to = query.to ?? toKigaliIsoDate();
  return { from: query.from ?? addDaysIso(to, -29), to };
}

function sumColumns(rows: Record<string, ReportCell>[], keys: string[], places: 2 | 3 = 2): Record<string, ReportCell> {
  const totals: Record<string, ReportCell> = {};
  for (const key of keys) totals[key] = (places === 2 ? d2 : d3)(rows.reduce((sum, row) => sum.plus(String(row[key] ?? 0)), new Decimal(0)));
  return totals;
}

const SALES_LABEL: Record<string, string> = { NORMAL: 'N', COPY: 'C', TRAINING: 'T', PROFORMA: 'P' };

async function sales(query: DetailedReportQuery, ctx: DetailedContext, from: string, to: string) {
  const salesType = query.salesType ?? 'NORMAL';
  const invoices = await prisma.salesInvoice.findMany({
    where: {
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      salesType,
      status: { in: ['APPROVED', 'REFUNDED'] },
      salesDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) },
      ...(query.paymentTypeCd ? { paymentTypeCd: query.paymentTypeCd } : {}),
      ...(query.q ? { OR: [{ custName: { contains: query.q, mode: 'insensitive' } }, { custTin: { contains: query.q } }] } : {}),
    },
    include: { signature: { select: { rcptNo: true, totRcptNo: true, label: true } } },
    orderBy: [{ salesDate: 'asc' }, { invcNo: 'asc' }],
    take: LIMIT + 1,
  });
  const rows = invoices.slice(0, LIMIT).map((inv) => {
    const sign = inv.receiptType === 'REFUND' ? -1 : 1;
    return {
      date: day(inv.salesDate),
      invcNo: inv.invcNo,
      receiptNo: inv.signature ? `${inv.signature.rcptNo}/${inv.signature.totRcptNo} ${inv.signature.label}` : '',
      type: `${SALES_LABEL[inv.salesType]}${inv.receiptType === 'REFUND' ? 'R' : 'S'}`,
      customer: inv.custName ?? '',
      tin: inv.custTin ?? '',
      payment: inv.paymentTypeCd ?? '',
      net: d2(new Decimal(inv.totAmt.toString()).minus(inv.totTaxAmt.toString()).times(sign)),
      vat: d2(new Decimal(inv.totTaxAmt.toString()).times(sign)),
      total: d2(new Decimal(inv.totAmt.toString()).times(sign)),
    };
  });
  return {
    title: `Sales report (${salesType.toLowerCase()})`,
    columns: [left('date', 'Date'), right('invcNo', 'Invoice no.'), left('receiptNo', 'SDC receipt no.'), left('type', 'Type'), left('customer', 'Customer'), left('tin', 'TIN'), left('payment', 'Payment'), right('net', 'Excl. VAT'), right('vat', 'VAT'), right('total', 'Total')],
    rows,
    totals: sumColumns(rows, ['net', 'vat', 'total']),
    truncated: invoices.length > LIMIT,
  };
}

async function purchases(query: DetailedReportQuery, ctx: DetailedContext, from: string, to: string) {
  const found = await prisma.purchase.findMany({
    where: {
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      status: { in: ['APPROVED', 'REFUNDED'] },
      purchasedAt: { gte: kigaliDayStart(from), lt: kigaliDayStart(addDaysIso(to, 1)) },
      ...(query.paymentTypeCd ? { paymentTypeCd: query.paymentTypeCd } : {}),
      ...(query.q ? { OR: [{ supplierName: { contains: query.q, mode: 'insensitive' } }, { spplrTin: { contains: query.q } }] } : {}),
    },
    orderBy: [{ purchasedAt: 'asc' }, { purchaseNo: 'asc' }],
    take: LIMIT + 1,
  });
  const rows = found.slice(0, LIMIT).map((p) => {
    const sign = p.receiptTypeCd === 'R' ? -1 : 1;
    const total = new Decimal(p.totalAmount.toString());
    const vat = new Decimal(p.totTaxAmt.toString());
    return {
      date: kigaliDay(p.purchasedAt),
      purchaseNo: p.purchaseNo,
      type: p.receiptTypeCd === 'R' ? 'Return' : 'Purchase',
      supplier: p.supplierName,
      tin: p.spplrTin ?? '',
      payment: p.paymentTypeCd,
      purchaseCode: p.purchaseCode ?? '',
      net: d2(total.minus(vat).times(sign)),
      vat: d2(vat.times(sign)),
      total: d2(total.times(sign)),
    };
  });
  return {
    title: 'Purchases report',
    columns: [left('date', 'Date'), left('purchaseNo', 'Purchase no.'), left('type', 'Type'), left('supplier', 'Supplier'), left('tin', 'TIN'), left('payment', 'Payment'), left('purchaseCode', 'Purchase code'), right('net', 'Excl. VAT'), right('vat', 'VAT'), right('total', 'Total')],
    rows,
    totals: sumColumns(rows, ['net', 'vat', 'total']),
    truncated: found.length > LIMIT,
  };
}

async function stock(query: DetailedReportQuery, ctx: DetailedContext, from: string, to: string) {
  const lines = await prisma.stockMovementLine.findMany({
    where: {
      ...(query.itemId ? { itemId: query.itemId } : {}),
      item: { companyId: ctx.companyId },
      movement: {
        branchId: ctx.branchId,
        occurredAt: { gte: kigaliDayStart(from), lt: kigaliDayStart(addDaysIso(to, 1)) },
        ...(query.sarTyCd ? { sarTyCd: query.sarTyCd } : {}),
      },
    },
    include: { movement: { select: { sarNo: true, sarTyCd: true, occurredAt: true, sourceType: true, warehouse: { select: { name: true } } } }, item: { select: { itemCd: true, name: true } } },
    orderBy: [{ movement: { sarNo: 'asc' } }, { itemSeq: 'asc' }],
    take: LIMIT + 1,
  });
  const rows = lines.slice(0, LIMIT).map((line) => {
    const incoming = stockDirection(line.movement.sarTyCd) === 'IN';
    const qty = new Decimal(line.qty.toString());
    return {
      date: kigaliDay(line.movement.occurredAt),
      sarNo: line.movement.sarNo,
      type: line.movement.sarTyCd,
      source: line.movement.sourceType,
      warehouse: line.movement.warehouse.name,
      itemCd: line.item.itemCd,
      item: line.item.name,
      qtyIn: incoming ? d3(qty) : d3(0),
      qtyOut: incoming ? d3(0) : d3(qty),
      value: d2(qty.times(line.unitCost.toString()).times(incoming ? 1 : -1)),
      balance: d3(line.balanceAfter.toString()),
    };
  });
  return {
    title: 'Stock movements report',
    columns: [left('date', 'Date'), right('sarNo', 'Movement'), left('type', 'Type'), left('source', 'Source'), left('warehouse', 'Warehouse'), left('itemCd', 'Code'), left('item', 'Item'), right('qtyIn', 'In'), right('qtyOut', 'Out'), right('value', 'Value (cost)'), right('balance', 'Balance after')],
    rows,
    totals: { ...sumColumns(rows, ['qtyIn', 'qtyOut'], 3), ...sumColumns(rows, ['value']) },
    truncated: lines.length > LIMIT,
  };
}

async function items(query: DetailedReportQuery, ctx: DetailedContext) {
  const found = await prisma.item.findMany({
    where: {
      companyId: ctx.companyId,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.active ? { active: query.active === 'true' } : {}),
      ...(query.q ? { OR: [{ name: { contains: query.q, mode: 'insensitive' } }, { itemCd: { contains: query.q, mode: 'insensitive' } }, { barcode: query.q }] } : {}),
    },
    include: { category: { select: { name: true } } },
    orderBy: [{ name: 'asc' }, { itemCd: 'asc' }],
    take: LIMIT + 1,
  });
  const balances = await prisma.stockBalance.groupBy({
    by: ['itemId'],
    where: { itemId: { in: found.map((item) => item.id) }, warehouse: { branchId: ctx.branchId } },
    _sum: { qty: true },
  });
  const onHand = new Map(balances.map((row) => [row.itemId, new Decimal(row._sum.qty?.toString() ?? 0)]));
  const rows = found.slice(0, LIMIT).map((item) => ({
    itemCd: item.itemCd,
    name: item.name,
    category: item.category?.name ?? '',
    barcode: item.barcode ?? '',
    type: item.itemTyCd,
    tax: item.taxTyCd,
    price: d2(item.defaultPrice.toString()),
    cost: d2(item.costPrice.toString()),
    stock: item.itemTyCd === 'SERVICE' ? '' : d3(onHand.get(item.id) ?? 0),
    active: item.active ? 'Yes' : 'No',
  }));
  return {
    title: 'Items report',
    columns: [left('itemCd', 'Code'), left('name', 'Name'), left('category', 'Category'), left('barcode', 'Barcode'), left('type', 'Type'), left('tax', 'Tax'), right('price', 'Price'), right('cost', 'Cost'), right('stock', 'In stock'), left('active', 'Active')],
    rows,
    totals: null,
    truncated: found.length > LIMIT,
  };
}

const IMPORT_STATUS: Record<string, string> = { '1': 'Waiting', '2': 'Unmapped', '3': 'Approved', '4': 'Cancelled' };

async function imports(query: DetailedReportQuery, ctx: DetailedContext, from: string, to: string) {
  const found = await prisma.importItem.findMany({
    where: {
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      dclDe: { gte: from.replace(/-/g, ''), lte: to.replace(/-/g, '') },
      ...(query.statusCd ? { statusCd: query.statusCd } : {}),
      ...(query.q ? { OR: [{ itemName: { contains: query.q, mode: 'insensitive' } }, { dclNo: { contains: query.q } }, { supplierName: { contains: query.q, mode: 'insensitive' } }] } : {}),
    },
    orderBy: [{ dclDe: 'asc' }, { dclNo: 'asc' }, { itemSeq: 'asc' }],
    take: LIMIT + 1,
  });
  const rows = found.slice(0, LIMIT).map((row) => ({
    date: `${row.dclDe.slice(0, 4)}-${row.dclDe.slice(4, 6)}-${row.dclDe.slice(6, 8)}`,
    dclNo: row.dclNo,
    hsCd: row.hsCd,
    item: row.itemName,
    supplier: row.supplierName ?? '',
    origin: row.originCountry ?? '',
    qty: d2(row.qty.toString()),
    status: IMPORT_STATUS[row.statusCd] ?? row.statusCd,
    landed: row.landedCost ? d2(row.landedCost.toString()) : '',
  }));
  return {
    title: 'Imports report',
    columns: [left('date', 'Declaration date'), left('dclNo', 'Declaration no.'), left('hsCd', 'HS code'), left('item', 'Item'), left('supplier', 'Supplier'), left('origin', 'Origin'), right('qty', 'Quantity'), left('status', 'Status'), right('landed', 'Landed cost')],
    rows,
    totals: { qty: d2(rows.reduce((sum, row) => sum.plus(row.qty), new Decimal(0))), landed: d2(rows.reduce((sum, row) => sum.plus(row.landed || 0), new Decimal(0))) },
    truncated: found.length > LIMIT,
  };
}

/** Output VAT (signed normal sales less refunds) against input VAT (approved purchases less returns) per day or month. */
async function vat(query: DetailedReportQuery, ctx: DetailedContext, from: string, to: string) {
  const unit = query.groupBy === 'day' ? 'day' : 'month';
  const output = await prisma.$queryRaw<{ period: string; taxable: Prisma.Decimal; vat: Prisma.Decimal }[]>`
    SELECT to_char(date_trunc(${unit}, s."salesDate"), 'YYYY-MM-DD') AS period,
           SUM(CASE WHEN s."receiptType" = 'REFUND' THEN -1 ELSE 1 END * (s."totAmt" - s."totTaxAmt")) AS taxable,
           SUM(CASE WHEN s."receiptType" = 'REFUND' THEN -1 ELSE 1 END * s."totTaxAmt") AS vat
    FROM "SalesInvoice" s
    WHERE s."companyId" = ${ctx.companyId}::uuid AND s."branchId" = ${ctx.branchId}::uuid AND s."salesType" = 'NORMAL'
      AND s."status" IN ('APPROVED', 'REFUNDED') AND s."salesDate" BETWEEN ${from}::date AND ${to}::date
    GROUP BY 1`;
  const input = await prisma.$queryRaw<{ period: string; taxable: Prisma.Decimal; vat: Prisma.Decimal }[]>`
    SELECT to_char(date_trunc(${unit}, (p."purchasedAt" AT TIME ZONE 'Africa/Kigali')::date), 'YYYY-MM-DD') AS period,
           SUM(CASE WHEN p."receiptTypeCd" = 'R' THEN -1 ELSE 1 END * (p."totalAmount" - p."totTaxAmt")) AS taxable,
           SUM(CASE WHEN p."receiptTypeCd" = 'R' THEN -1 ELSE 1 END * p."totTaxAmt") AS vat
    FROM "Purchase" p
    WHERE p."companyId" = ${ctx.companyId}::uuid AND p."branchId" = ${ctx.branchId}::uuid AND p."status" IN ('APPROVED', 'REFUNDED')
      AND p."purchasedAt" >= ${kigaliDayStart(from)} AND p."purchasedAt" < ${kigaliDayStart(addDaysIso(to, 1))}
    GROUP BY 1`;
  const periods = new Map<string, { outTaxable: Decimal; outVat: Decimal; inTaxable: Decimal; inVat: Decimal }>();
  const slot = (period: string) => {
    const existing = periods.get(period);
    if (existing) return existing;
    const created = { outTaxable: new Decimal(0), outVat: new Decimal(0), inTaxable: new Decimal(0), inVat: new Decimal(0) };
    periods.set(period, created);
    return created;
  };
  for (const row of output) Object.assign(slot(row.period), { outTaxable: new Decimal(row.taxable.toString()), outVat: new Decimal(row.vat.toString()) });
  for (const row of input) Object.assign(slot(row.period), { inTaxable: new Decimal(row.taxable.toString()), inVat: new Decimal(row.vat.toString()) });
  const rows = [...periods.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, v]) => ({
      period: unit === 'month' ? period.slice(0, 7) : period,
      outTaxable: d2(v.outTaxable),
      outVat: d2(v.outVat),
      inTaxable: d2(v.inTaxable),
      inVat: d2(v.inVat),
      payable: d2(v.outVat.minus(v.inVat)),
    }));
  return {
    title: 'VAT summary',
    columns: [left('period', 'Period'), right('outTaxable', 'Sales excl. VAT'), right('outVat', 'Output VAT'), right('inTaxable', 'Purchases excl. VAT'), right('inVat', 'Input VAT'), right('payable', 'VAT payable')],
    rows,
    totals: sumColumns(rows, ['outTaxable', 'outVat', 'inTaxable', 'inVat', 'payable']),
    truncated: false,
  };
}

export async function detailedReport(kind: DetailedReportKind, query: DetailedReportQuery, ctx: DetailedContext): Promise<ReportTableDto> {
  const { from, to } = range(query);
  const built =
    kind === 'sales' ? await sales(query, ctx, from, to)
    : kind === 'purchases' ? await purchases(query, ctx, from, to)
    : kind === 'stock' ? await stock(query, ctx, from, to)
    : kind === 'items' ? await items(query, ctx)
    : kind === 'imports' ? await imports(query, ctx, from, to)
    : await vat(query, ctx, from, to);
  return { kind, from: kind === 'items' ? null : from, to: kind === 'items' ? null : to, ...built };
}
