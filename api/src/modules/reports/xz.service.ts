/**
 * X and Z reports (CMSR-76, RRA #20, CIS 18–20, Test T20).
 *
 *  - X: everything since the last Z (or the first receipt), nothing is reset.
 *  - Z: once per business day (CIS 19: the daily report at the end of the day); the same figures, numbered (reportNo = the rptNo of those receipts), stored immutably and written to the
 *    electronic journal in the same transaction. periodFrom is the previous Z's periodTo, so a skipped day is
 *    covered by the next report (CIS 20).
 *  - Figures come from the signed (APPROVED / REFUNDED) receipts of the device that were SIGNED in the period,
 *    so a sale queued while the VSDC was away and signed after a Z is counted by the next one, never by none.
 *    "incomplete sales" counts normal sales of the period that have no VSDC signature when the report is made.
 */
import { Prisma } from '@prisma/client';
import { Decimal, toKigaliIsoDate, type ListZReportsQuery, type XReportDto, type XReportQuery, type XZReportData, type ZReportDto, type ZReportListDto } from '@cmsr/shared';
import { renderXzReport } from '@cmsr/receipt-renderer';
import * as auditService from '../../lib/auditService.js';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { invalidateOverview } from '../dashboard/overview.service.js';
import * as journal from '../journal/journal.service.js';
import { getSettings } from '../settings/settings.service.js';
import { paymentMethodNames } from './rraLists.js';

export type XzContext = { companyId: string; branchId: string; userId: string; ip?: string };

const SIGNED = ['APPROVED', 'REFUNDED'] as const;
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const sum = (values: Decimal.Value[]) => values.reduce<Decimal>((total, value) => total.plus(value), new Decimal(0));
const LABELS = ['A', 'B', 'C', 'D'] as const;

/** The branch's device for receipts: the oldest initialized active one (423 when none). */
async function reportDevice(branchId: string) {
  const device = await prisma.device.findFirst({
    where: { branchId, active: true, initializedAt: { not: null } },
    orderBy: { initializedAt: 'asc' },
  });
  if (!device) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', "Initialize this branch's VSDC device first: reports are numbered per device");
  return device;
}

async function periodStart(db: Pick<Prisma.TransactionClient, 'zReport'>, deviceId: string): Promise<Date> {
  const last = await db.zReport.findFirst({ where: { deviceId }, orderBy: { reportNo: 'desc' }, select: { periodTo: true } });
  return last?.periodTo ?? new Date(0);
}

async function compute(
  db: Prisma.TransactionClient | typeof prisma,
  input: { companyId: string; device: { id: string; mrcNo: string | null }; reportType: 'X' | 'Z'; reportNo?: number; from: Date; to: Date; madeAt?: Date },
): Promise<XZReportData> {
  const names = await paymentMethodNames();
  const [company, settings, rates] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: input.companyId }, select: { tradeName: true, tin: true } }),
    getSettings({ companyId: input.companyId }),
    db.taxRate.findMany({ orderBy: { sortOrder: 'asc' } }),
  ]);
  const signed = await db.salesInvoice.findMany({
    where: { deviceId: input.device.id, status: { in: [...SIGNED] }, signature: { is: { createdAt: { gte: input.from, lt: input.to } } } },
    include: { payments: true, lines: { select: { qty: true } } },
  });
  const of = (salesType: string, receiptType?: string) => signed.filter((inv) => inv.salesType === salesType && (!receiptType || inv.receiptType === receiptType));
  const ns = of('NORMAL', 'SALE');
  const nr = of('NORMAL', 'REFUND');
  const total = (rows: typeof signed) => sum(rows.map((inv) => inv.totAmt.toString()));
  const byLabel = (rows: typeof signed, kind: 'taxbl' | 'tax') => (label: string) => sum(rows.map((inv) => inv[`${kind === 'taxbl' ? 'taxblAmt' : 'taxAmt'}${label}` as 'taxblAmtA'].toString()));
  const rateOf = new Map(rates.map((rate) => [rate.code, rate.rate.toString()]));
  const labelFor = (code: string) => `${code} ${rateOf.get(code) ?? '0.00'}%`;

  const nsTotalByGroup: Record<string, string> = {};
  for (const code of LABELS) nsTotalByGroup[code] = d2(byLabel(ns, 'taxbl')(code)); // taxblAmt is the VAT-inclusive total of the label (RRA)

  const methods = new Map<string, { sales: Decimal; refunds: Decimal }>();
  const taxMethods = new Map<string, { sales: Decimal; refunds: Decimal }>();
  for (const inv of [...ns, ...nr]) {
    const invoiceTotal = new Decimal(inv.totAmt.toString());
    for (const payment of inv.payments) {
      const row = methods.get(payment.methodCd) ?? { sales: new Decimal(0), refunds: new Decimal(0) };
      const taxRow = taxMethods.get(payment.methodCd) ?? { sales: new Decimal(0), refunds: new Decimal(0) };
      // The VAT of a receipt belongs to its payments in proportion to what each paid.
      const share = invoiceTotal.isZero() ? new Decimal(0) : new Decimal(inv.totTaxAmt.toString()).times(payment.amount.toString()).dividedBy(invoiceTotal);
      if (inv.receiptType === 'SALE') {
        row.sales = row.sales.plus(payment.amount.toString());
        taxRow.sales = taxRow.sales.plus(share);
      } else {
        row.refunds = row.refunds.plus(payment.amount.toString());
        taxRow.refunds = taxRow.refunds.plus(share);
      }
      methods.set(payment.methodCd, row);
      taxMethods.set(payment.methodCd, taxRow);
    }
  }
  const countOf = (salesType: string, receiptType: string) => signed.filter((inv) => inv.salesType === salesType && inv.receiptType === receiptType).length;
  const shifts = await db.cashShift.findMany({ where: { deviceId: input.device.id, openedAt: { gte: input.from, lt: input.to } }, select: { openingFloat: true } });
  const incomplete = await db.salesInvoice.count({
    where: { deviceId: input.device.id, salesType: 'NORMAL', status: { in: ['PENDING_SIGNATURE', 'FAILED'] }, createdAt: { gte: input.from, lt: input.to } },
  });
  const group = (rows: typeof signed) => ({ count: rows.length, amount: d2(total(rows)) });

  return {
    tradeName: company.tradeName,
    tin: company.tin ?? '',
    reportType: input.reportType,
    ...(input.reportNo ? { reportNo: input.reportNo } : {}),
    generatedAt: (input.madeAt ?? input.to).toISOString(),
    periodFrom: input.from.toISOString(),
    periodTo: input.to.toISOString(),
    cisDesignation: `${config.CIS_NAME} ${settings.softwareVersion}`,
    mrc: input.device.mrcNo ?? '',
    nsTotal: d2(total(ns)),
    nsTotalByGroup,
    nsCount: ns.length,
    nrTotal: d2(total(nr)),
    nrCount: nr.length,
    taxableByRate: LABELS.map((code) => ({ label: labelFor(code), sales: d2(byLabel(ns, 'taxbl')(code)), refunds: d2(byLabel(nr, 'taxbl')(code)) })),
    taxByRate: LABELS.map((code) => ({ label: labelFor(code), sales: d2(byLabel(ns, 'tax')(code)), refunds: d2(byLabel(nr, 'tax')(code)) })),
    openingDeposit: d2(sum(shifts.map((shift) => shift.openingFloat.toString()))),
    itemsSold: sum(ns.flatMap((inv) => inv.lines.map((line) => line.qty.toString()))).toDecimalPlaces(3).toString(),
    copies: group(of('COPY')),
    training: group(of('TRAINING')),
    proforma: group(of('PROFORMA')),
    paymentsByMethod: [...methods.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([methodCd, row]) => ({ methodCd, methodName: names.get(methodCd), sales: d2(row.sales), refunds: d2(row.refunds) })),
    taxByMethod: [...taxMethods.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([methodCd, row]) => ({ methodCd, sales: d2(row.sales), refunds: d2(row.refunds) })),
    copiesBy: { CS: countOf('COPY', 'SALE'), CR: countOf('COPY', 'REFUND') },
    trainingBy: { TS: countOf('TRAINING', 'SALE'), TR: countOf('TRAINING', 'REFUND') },
    discounts: d2(sum(ns.map((inv) => inv.totDiscount.toString()))),
    otherReductions: '0.00',
    incompleteSales: incomplete,
  };
}

const widthOf = async (companyId: string): Promise<40 | 48> => ((await getSettings({ companyId })).receiptWidth === 58 ? 40 : 48);

const startOfDay = (day: string) => new Date(`${day}T00:00:00.000+02:00`);
const endOfDay = (day: string) => new Date(`${day}T23:59:59.999+02:00`);

/** The X report's period: the chosen Kigali days, or everything since the last Z. It never runs past now. */
async function xPeriod(db: Pick<Prisma.TransactionClient, 'zReport'>, deviceId: string, query: Pick<XReportQuery, 'from' | 'to'>) {
  const now = new Date();
  const first = query.from ?? query.to;
  const last = query.to ?? query.from;
  if (!first || !last) return { from: await periodStart(db, deviceId), to: now, madeAt: now };
  const end = endOfDay(last);
  return { from: startOfDay(first), to: end < now ? end : now, madeAt: now };
}

/** GET /reports/x: since the last Z until now, or the chosen days. Changes nothing. */
export async function xReport(ctx: XzContext, query: Pick<XReportQuery, 'from' | 'to'> = {}): Promise<XReportDto> {
  const device = await reportDevice(ctx.branchId);
  const period = await xPeriod(prisma, device.id, query);
  const data = await compute(prisma, { companyId: ctx.companyId, device, reportType: 'X', ...period });
  return { data, printedText: renderXzReport(data, await widthOf(ctx.companyId)) };
}

/** POST /reports/x/print: the X report is printed, so it goes to the electronic journal too. */
export async function printXReport(ctx: XzContext, query: Pick<XReportQuery, 'from' | 'to'> = {}): Promise<XReportDto> {
  const device = await reportDevice(ctx.branchId);
  const width = await widthOf(ctx.companyId);
  return prisma.$transaction(async (tx) => {
    const data = await compute(tx, { companyId: ctx.companyId, device, reportType: 'X', ...(await xPeriod(tx, device.id, query)) });
    const printedText = renderXzReport(data, width);
    await journal.append(tx, { deviceId: device.id, label: 'X', text: printedText });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'XReport', entityId: device.id, after: { nsCount: data.nsCount, nsTotal: data.nsTotal }, ip: ctx.ip });
    return { data, printedText };
  });
}

async function toDto(row: { id: string; reportNo: number; periodFrom: Date; periodTo: Date; createdAt: Date; createdById: string; data: Prisma.JsonValue; printedText: string }): Promise<ZReportDto> {
  const user = await prisma.user.findUnique({ where: { id: row.createdById }, select: { username: true, fullName: true } });
  return {
    id: row.id,
    reportNo: row.reportNo,
    periodFrom: row.periodFrom.toISOString(),
    periodTo: row.periodTo.toISOString(),
    createdAt: row.createdAt.toISOString(),
    createdBy: user?.fullName || user?.username || '',
    data: row.data as unknown as XZReportData,
    printedText: row.printedText,
  };
}

/** The business day now, in Kigali. Tests move it forward to close several days in one run. */
export const businessDay = { today: (now: Date) => toKigaliIsoDate(now) };

/**
 * 409 when today is already closed. A Z belongs to the day of its last receipt, so closing yesterday in the
 * morning still leaves today's Z to be taken tonight.
 */
async function assertDayOpen(tx: Prisma.TransactionClient, deviceId: string, last: { reportNo: number; periodFrom: Date; periodTo: Date }, now: Date): Promise<void> {
  const today = businessDay.today(now);
  const lastReceipt = await tx.invoiceSignature.findFirst({
    where: { deviceId, createdAt: { gte: last.periodFrom, lt: last.periodTo } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  const since = await tx.invoiceSignature.count({ where: { deviceId, createdAt: { gte: last.periodTo } } });
  if (toKigaliIsoDate(lastReceipt?.createdAt ?? last.periodTo) === today || (toKigaliIsoDate(last.periodTo) === today && since === 0)) {
    throw new AppError(409, 'Z_ALREADY_TAKEN', `The day is already closed (Z report ${last.reportNo}). Receipts issued now go into the next Z report; use the X report to see them.`);
  }
}

/** POST /reports/z: closes the period, numbers it, stores it and writes it to the journal (one transaction). */
export async function createZReport(ctx: XzContext): Promise<ZReportDto> {
  const device = await reportDevice(ctx.branchId);
  const width = await widthOf(ctx.companyId);
  const row = await prisma.$transaction(async (tx) => {
    // The device row lock serializes Z reports (and journal entries) of the device.
    await tx.$queryRaw`SELECT "id" FROM "Device" WHERE "id" = ${device.id}::uuid FOR UPDATE`;
    const last = await tx.zReport.findFirst({ where: { deviceId: device.id }, orderBy: { reportNo: 'desc' }, select: { reportNo: true, periodFrom: true, periodTo: true } });
    const reportNo = (last?.reportNo ?? 0) + 1;
    const from = last?.periodTo ?? new Date(0);
    const to = new Date();
    if (last) await assertDayOpen(tx, device.id, last, to);
    const data = await compute(tx, { companyId: ctx.companyId, device, reportType: 'Z', reportNo, from, to });
    const printedText = renderXzReport(data, width);
    const created = await tx.zReport.create({
      data: { companyId: ctx.companyId, branchId: ctx.branchId, deviceId: device.id, reportNo, periodFrom: from, periodTo: to, data: data as unknown as Prisma.InputJsonValue, printedText, createdById: ctx.userId, createdAt: to },
    });
    await journal.append(tx, { deviceId: device.id, label: 'Z', text: printedText });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'ZReport', entityId: created.id, after: { reportNo, nsCount: data.nsCount, nsTotal: data.nsTotal }, ip: ctx.ip });
    return created;
  });
  // The dashboard's "missing Z" warning is stale now (CMSR-79).
  await invalidateOverview(ctx.branchId);
  return toDto(row);
}

export async function listZReports(query: ListZReportsQuery, ctx: XzContext): Promise<ZReportListDto> {
  const createdAt = { ...(query.from ? { gte: startOfDay(query.from) } : {}), ...(query.to ? { lte: endOfDay(query.to) } : {}) };
  const where = { companyId: ctx.companyId, branchId: ctx.branchId, ...(query.from || query.to ? { createdAt } : {}) };
  const [rows, total] = await Promise.all([
    prisma.zReport.findMany({ where, orderBy: { reportNo: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.zReport.count({ where }),
  ]);
  return { data: await Promise.all(rows.map(toDto)), page: query.page, pageSize: query.pageSize, total };
}

export async function getZReport(reportNo: number, ctx: XzContext): Promise<ZReportDto> {
  const device = await reportDevice(ctx.branchId);
  const row = await prisma.zReport.findFirst({ where: { deviceId: device.id, reportNo, companyId: ctx.companyId } });
  if (!row) throw new AppError(404, 'Z_REPORT_NOT_FOUND', `Z report ${reportNo} not found`);
  return toDto(row);
}
