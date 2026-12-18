import { CODE_CLASSES, Decimal, kigaliDayStart, toKigaliIsoDate, addDaysIso, type DetailedReportQuery, type PluReportDto, type ReportSheetDto } from '@cmsr/shared';
import { config } from '../../lib/config.js';
import { prisma } from '../../lib/prisma.js';
import { listCodes } from '../rra/codes.service.js';
import { formatReqDt, pullStatus } from '../rra/pullStatus.js';
import { amountText, fixedText, renderListPdf, type ListPdfInput } from './rraPdf.js';

/**
 * The sales, purchases, imports and PLU reports on RRA's landscape template (what RRA asked to see). Same filters
 * as the detailed reports; these builders add what the template shows and the table export does not (the items of a
 * receipt, the buyer's name, foreign-currency amounts).
 */
export type ListContext = { companyId: string; branchId: string };
export const RRA_LIST_KINDS = ['sales', 'purchases', 'imports'] as const;
export type RraListKind = (typeof RRA_LIST_KINDS)[number];

const LIMIT = 5000;
/** Plain number as the template prints quantities: 32002, 1025966, 2.5 (no thousands separators). */
const plain = (value: Decimal.Value) => String(Number(value));
const dateOnly = (date: Date) => date.toISOString().slice(0, 10);

export async function paymentMethodNames(): Promise<Map<string, string>> {
  return new Map((await listCodes(CODE_CLASSES.PAYMENT_METHOD, true)).map((code) => [code.cd, code.name]));
}
const company = (companyId: string) => prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { tradeName: true, tin: true } });
const range = (query: { from?: string; to?: string }) => {
  const to = query.to ?? toKigaliIsoDate();
  return { from: query.from ?? addDaysIso(to, -29), to };
};

const RECEIPT_TYPE: Record<string, string> = {
  'NORMAL:SALE': 'Sale',
  'NORMAL:REFUND': 'Refund',
  'COPY:SALE': 'Copy of sale',
  'COPY:REFUND': 'Copy of refund',
  'TRAINING:SALE': 'Training sale',
  'TRAINING:REFUND': 'Training refund',
  'PROFORMA:SALE': 'Proforma',
  'PROFORMA:REFUND': 'Proforma',
};

async function salesInput(query: DetailedReportQuery, ctx: ListContext, from: string, to: string): Promise<Omit<ListPdfInput, 'generatedAt' | 'tradeName' | 'tin'>> {
  const salesType = query.salesType ?? 'NORMAL';
  const names = await paymentMethodNames();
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
    include: { lines: { orderBy: { itemSeq: 'asc' }, select: { itemName: true, qty: true } }, payments: { select: { methodCd: true } }, signature: { select: { rcptNo: true, totRcptNo: true, label: true } } },
    orderBy: [{ salesDate: 'asc' }, { invcNo: 'asc' }],
    take: LIMIT,
  });
  let total = new Decimal(0);
  let vat = new Decimal(0);
  const rows = invoices.map((inv, index) => {
    const sign = inv.receiptType === 'REFUND' ? -1 : 1;
    const amount = new Decimal(inv.totAmt.toString()).times(sign);
    const tax = new Decimal(inv.totTaxAmt.toString()).times(sign);
    total = total.plus(amount);
    vat = vat.plus(tax);
    const methods = [...new Set(inv.payments.map((p) => p.methodCd))].map((cd) => names.get(cd) ?? cd);
    return [
      String(index + 1),
      inv.custTin ?? '',
      inv.custName ?? '',
      inv.signature ? `${inv.signature.rcptNo}/${inv.signature.totRcptNo} ${inv.signature.label}` : '',
      dateOnly(inv.salesDate),
      fixedText(amount.toString()),
      inv.lines.map((line) => `${line.itemName} x ${amountText(line.qty.toString())}`).join('\n'),
      fixedText(tax.toString()),
      RECEIPT_TYPE[`${inv.salesType}:${inv.receiptType}`] ?? inv.receiptType,
      (methods.length ? methods : [inv.paymentTypeCd ? (names.get(inv.paymentTypeCd) ?? inv.paymentTypeCd) : '']).join('\n'),
    ];
  });
  return {
    title: 'SALES REPORT',
    dateRange: `${from} - ${to}`,
    columns: [
      { label: '#', weight: 22 },
      { label: 'Buyer TIN', weight: 70 },
      { label: 'Buyer Name', weight: 95 },
      { label: 'Receipt Number', weight: 75 },
      { label: 'Invoice Date', weight: 62 },
      { label: 'Total Amount', weight: 68 },
      { label: 'Items', weight: 135 },
      { label: 'VAT', weight: 58 },
      { label: 'Receipt Type', weight: 62 },
      { label: 'Payment Method', weight: 78 },
    ],
    rows,
    totals: { label: 'Total Sales', labelSpan: 5, cells: [fixedText(total.toString()), '', fixedText(vat.toString()), '', ''] },
  };
}

async function purchasesInput(query: DetailedReportQuery, ctx: ListContext, from: string, to: string): Promise<Omit<ListPdfInput, 'generatedAt' | 'tradeName' | 'tin'>> {
  const found = await prisma.purchase.findMany({
    where: {
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      status: { in: ['APPROVED', 'REFUNDED'] },
      purchasedAt: { gte: kigaliDayStart(from), lt: kigaliDayStart(addDaysIso(to, 1)) },
      ...(query.paymentTypeCd ? { paymentTypeCd: query.paymentTypeCd } : {}),
      ...(query.q ? { OR: [{ supplierName: { contains: query.q, mode: 'insensitive' } }, { spplrTin: { contains: query.q } }] } : {}),
    },
    include: { lines: { orderBy: { itemSeq: 'asc' } } },
    orderBy: [{ purchasedAt: 'asc' }, { purchaseNo: 'asc' }],
    take: LIMIT,
  });
  const items = await prisma.item.findMany({ where: { id: { in: [...new Set(found.flatMap((p) => p.lines.map((l) => l.itemId).filter((id): id is string => Boolean(id))))] } }, select: { id: true, name: true, itemCd: true } });
  const byId = new Map(items.map((item) => [item.id, item]));
  // "Request Date": when the request to RRA brought the purchase. A manual purchase was never requested.
  const pulled = await prisma.rraIncomingPurchase.findMany({ where: { purchaseId: { in: found.map((p) => p.id) } }, select: { purchaseId: true, receivedAt: true } });
  const requestedAt = new Map(pulled.map((row) => [row.purchaseId, row.receivedAt]));
  const rows = found.map((p, index) => {
    const sign = p.receiptTypeCd === 'R' ? -1 : 1;
    return [
      String(index + 1),
      p.spplrTin ?? '',
      p.supplierName,
      String(p.spplrInvcNo ?? p.purchaseNo),
      requestedAt.has(p.id) ? toKigaliIsoDate(requestedAt.get(p.id)!) : '-',
      amountText(new Decimal(p.totalAmount.toString()).times(sign).toString()),
      p.lines
        .map((line) => {
          const item = line.itemId ? byId.get(line.itemId) : undefined;
          return `${line.spplrItemNm ?? item?.name ?? ''}=>${item?.itemCd ?? line.spplrItemCd ?? ''}=>${amountText(line.qty.toString())}${line.qtyUnitCd ?? ''}`;
        })
        .join('\n'),
      String(p.lines.length),
    ];
  });
  return {
    title: 'Purchases REPORT',
    dateRange: `${from} - ${to}`,
    columns: [
      { label: '#', weight: 22 },
      { label: 'Supplier TIN', weight: 70 },
      { label: 'Supplier Name', weight: 130 },
      { label: 'Invoice Number', weight: 80 },
      { label: 'Request Date', weight: 65 },
      { label: 'Total Amount', weight: 75 },
      { label: 'Items', weight: 250 },
      { label: 'Total Item', weight: 50 },
    ],
    rows,
  };
}

async function importsInput(query: DetailedReportQuery, ctx: ListContext, from: string, to: string): Promise<Omit<ListPdfInput, 'generatedAt' | 'tradeName' | 'tin'>> {
  const found = await prisma.importItem.findMany({
    where: {
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      dclDe: { gte: from.replace(/-/g, ''), lte: to.replace(/-/g, '') },
      ...(query.statusCd ? { statusCd: query.statusCd } : {}),
      ...(query.q ? { OR: [{ itemName: { contains: query.q, mode: 'insensitive' } }, { dclNo: { contains: query.q } }, { supplierName: { contains: query.q, mode: 'insensitive' } }] } : {}),
    },
    orderBy: [{ dclDe: 'asc' }, { dclNo: 'asc' }, { itemSeq: 'asc' }],
    take: LIMIT,
  });
  const rows = found.map((row, index) => [
    String(index + 1),
    toKigaliIsoDate(row.createdAt), // when the request to RRA brought this declaration
    row.dclNo,
    row.itemName,
    plain(row.qty.toString()),
    row.qtyUnitCd ?? '',
    row.supplierName ?? '',
    row.agentName ?? '',
    row.fcurAmount ? String(Number(row.fcurAmount.toString())) : '',
    row.fcurCode ?? '',
  ]);
  return {
    title: 'Imports REPORT',
    dateRange: `${from} - ${to}`,
    columns: [
      { label: '#', weight: 22 },
      { label: 'Request\nDate', weight: 50 },
      { label: 'Declaration\nNumber', weight: 66 },
      { label: 'Item Name', weight: 105 },
      { label: 'Quantity', weight: 42 },
      { label: 'Quantity\nUnit Code', weight: 48 },
      { label: 'Supplier name', weight: 170 },
      { label: 'Agent name', weight: 78 },
      { label: 'Invoice\nForeign\nCurrency\nAmount', weight: 58 },
      { label: 'Invoice\nForeign\nCurrency', weight: 58 },
    ],
    rows,
  };
}

/** The detailed report kinds that have an RRA template. */
export const hasRraTemplate = (kind: string): kind is RraListKind => (RRA_LIST_KINDS as readonly string[]).includes(kind);

const printed = (sheet: ReportSheetDto) => renderListPdf({ ...sheet, generatedAt: new Date(sheet.generatedAt) });

/** The sales, purchases or imports report as it prints: for the page on screen and for the PDF. */
export async function rraListSheet(kind: RraListKind, query: DetailedReportQuery, ctx: ListContext): Promise<ReportSheetDto> {
  const { from, to } = range(query);
  const input = kind === 'sales' ? await salesInput(query, ctx, from, to) : kind === 'purchases' ? await purchasesInput(query, ctx, from, to) : await importsInput(query, ctx, from, to);
  const co = await company(ctx.companyId);
  // Purchases and imports are pulled from RRA: say from which request date, and when.
  let lastRequest: string | undefined;
  if (kind !== 'sales') {
    const status = await pullStatus(kind, ctx.branchId);
    lastRequest = status.lastSyncAt ? `Last request date: ${formatReqDt(status.lastReqDt)}` : 'Last request date: not pulled from RRA yet';
  }
  return { ...input, tradeName: co.tradeName, tin: co.tin ?? '', generatedAt: new Date().toISOString(), lastRequest };
}

export async function rraListPdf(kind: RraListKind, query: DetailedReportQuery, ctx: ListContext): Promise<{ file: Buffer; base: string }> {
  const { from, to } = range(query);
  return { file: await printed(await rraListSheet(kind, query, ctx)), base: `${kind}-${from}-${to}` };
}

/** The PLU report on the template (RRA #24, T21). */
export async function pluPdf(report: PluReportDto, ctx: { companyId: string }): Promise<Buffer> {
  return printed(await pluSheet(report, ctx));
}

export async function pluSheet(report: PluReportDto, ctx: { companyId: string }): Promise<ReportSheetDto> {
  const co = await company(ctx.companyId);
  return {
    title: 'PLU REPORT',
    tradeName: co.tradeName,
    tin: co.tin ?? '',
    dateRange: `${report.from} - ${report.to}`,
    columns: [
      { label: 'No', weight: 30 },
      { label: 'Item Name', weight: 200 },
      { label: 'Item Code', weight: 110 },
      { label: 'Unit Price', weight: 70 },
      { label: 'Tax Rate', weight: 55 },
      { label: 'Sold Quantity', weight: 70 },
      { label: 'Remain Quantity', weight: 70 },
      { label: 'Amount', weight: 75 },
    ],
    rows: report.rows.map((row, index) => [
      String(index + 1),
      row.name,
      row.itemCd ?? '',
      row.unitPrice ? `${fixedText(row.unitPrice)}${row.priceVaries ? ' (avg)' : ''}` : '',
      row.taxRate ? `${Number(row.taxRate)}%` : '',
      plain(row.qtySold),
      row.remainingStock === null ? '-' : plain(row.remainingStock),
      fixedText(row.amount),
    ]),
    totals: { label: 'Total', labelSpan: 7, cells: [fixedText(report.totals.amount)] },
    generatedAt: new Date().toISOString(),
    footerLines: [config.CIS_NAME],
  };
}

