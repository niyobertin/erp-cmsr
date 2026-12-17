/**
 * The words and figures of the printed reports, shared by the PDF and the page that shows the report on screen,
 * so that the two cannot differ.
 */
import { toKigaliIsoDate } from './date.js';
import { Decimal } from './money.js';
import type { XZReportData } from './xzReports.js';

/** A landscape list report (sales, purchases, PLU, imports) as it prints: every cell already formatted. */
export type ReportSheetDto = {
  title: string;
  tradeName: string;
  tin: string;
  /** "2024-09-23 - 2024-09-27" */
  dateRange: string;
  columns: { label: string; weight: number }[];
  /** One string per cell; a newline starts a new line inside the cell. */
  rows: string[][];
  /** The total row: label across the first `labelSpan` columns, then the cells for the rest. */
  totals?: { label: string; labelSpan: number; cells: string[] };
  /** A line under the date (purchases and imports pulled from RRA). */
  lastRequest?: string;
  footerLines?: string[];
  generatedAt: string;
};

/** 2024-10-08 08:10:13 on the Kigali clock. */
export const kigaliStamp = (date: Date = new Date()) =>
  `${toKigaliIsoDate(date)} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date)}`;

/** 37000 → "37,000", 5644.07 → "5,644.07", 0 → "0" (the X and Z reports drop empty decimals). */
export const amountText = (value: Decimal.Value) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** Always two decimals: "0.00", "1,525.42". */
export const fixedText = (value: Decimal.Value) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type XzRow = { label: string; value?: string; nested?: { head: string[]; rows: string[][] } };

export function xzRows(data: XZReportData, names: Map<string, string> = new Map()): XzRow[] {
  const name = (row: { methodCd: string; methodName?: string }) => names.get(row.methodCd) ?? row.methodName ?? row.methodCd;
  const money = (value: string) => `${amountText(value)} RWF`;
  const byGroup = Object.values(data.nsTotalByGroup).reduce((sum, value) => sum.plus(value), new Decimal(0));
  const split = { head: ['Payment', 'Amount(NS)', 'Amount(NR)'], rows: data.paymentsByMethod.map((m) => [name(m), money(m.sales), money(m.refunds)]) };
  // Taxable and tax amounts are per tax rate (CIS §18.1.10–11); payments have their own row.
  const byRate = (rows: XZReportData['taxByRate'], text: (value: string) => string) => ({
    head: ['Tax rate', 'Amount(NS)', 'Amount(NR)'],
    rows: rows.map((row) => [row.label, `${text(row.sales)} RWF`, `${text(row.refunds)} RWF`]),
  });
  const counted = (count: string, amount: string) => `${count} — ${money(amount)}`;
  const items = Number(data.itemsSold);
  return [
    { label: 'Total Sales Amount (NS)', value: money(data.nsTotal) },
    { label: 'Total Sales Amount by Main Groups', value: money(byGroup.toString()) },
    { label: 'Number of Sales Receipts (NS)', value: String(data.nsCount) },
    { label: 'Total Refund Amount (NR)', value: money(data.nrTotal) },
    { label: 'Number of Refund Receipts (NR)', value: String(data.nrCount) },
    { label: 'Taxable Amounts', nested: byRate(data.taxableByRate, amountText) },
    { label: 'Opening deposit', value: money(data.openingDeposit) },
    { label: 'Number of items sold', value: amountText(Number.isFinite(items) ? items : 0) },
    { label: 'Tax Amounts', nested: byRate(data.taxByRate, fixedText) },
    { label: 'Number of Receipt Copies (CS/CR) and amount', value: counted(data.copiesBy ? `CS : ${data.copiesBy.CS} | CR : ${data.copiesBy.CR}` : String(data.copies.count), data.copies.amount) },
    { label: 'Number of Receipts in Training Mode (TS/TR) and amount', value: counted(data.trainingBy ? `TS : ${data.trainingBy.TS} | TR : ${data.trainingBy.TR}` : String(data.training.count), data.training.amount) },
    { label: 'Number of Advance Receipts in Proforma Mode (PS) and amount', value: counted(String(data.proforma.count), data.proforma.amount) },
    { label: 'Total Sales divided according to means of payment for sales (NS) and refund (NR) receipts', nested: split },
    { label: 'All discounts', value: money(data.discounts) },
    { label: 'Number of incomplete sales', value: String(data.incompleteSales) },
    { label: 'Other registrations that have reduced the day sales and their amount', value: Number(data.otherReductions) ? money(data.otherReductions) : 'None' },
  ];
}

/** The day, or the first and last day, an X or Z report is about. */
export function xzDateText(data: XZReportData): string {
  const day = (iso: string) => toKigaliIsoDate(new Date(iso));
  const fromTheStart = new Date(data.periodFrom).getTime() < 946_684_800_000;
  return data.reportType === 'Z' || fromTheStart || day(data.periodFrom) === day(data.periodTo) ? day(data.periodTo) : `${day(data.periodFrom)} - ${day(data.periodTo)}`;
}

/** The header lines: who, which system and machine, which report and when (CIS §18.1.1–4, §19.1.1–4). */
export function xzHeader(data: XZReportData, dateText: string = xzDateText(data)): [string, string][] {
  return [
    ['Trade Name:', data.tradeName],
    ['TIN:', data.tin],
    ['CIS:', data.cisDesignation],
    ['MRC:', data.mrc],
    ['Report:', data.reportType === 'Z' ? `Z daily report${data.reportNo ? ` #${data.reportNo}` : ''}` : 'X daily report'],
    ['Date:', `${dateText} (made ${kigaliStamp(new Date(data.generatedAt))})`],
  ];
}
