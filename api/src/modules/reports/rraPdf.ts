import PDFDocument from 'pdfkit';
import { Decimal, toKigaliIsoDate, type XZReportData } from '@cmsr/shared';
import { invoiceAssets } from '../sales/invoiceAssets.js';

/**
 * The RRA report templates (the PDFs RRA asked for): X and Z reports on portrait A4 with the brown header and the
 * orange table, and the sales / purchases / PLU / imports lists on landscape A4 with the brown-grey table header.
 * Colours and layout are measured from RRA's sample files.
 */
const BROWN = '#904A2A';
const ORANGE = '#EB6B2A';
const GRID = '#DDDDDD';
const PAGE_GREY = '#F7F7F7';
const LIST_HEAD = '#8B6959';
const TOTAL_ROW = '#F2F2F2';

const collect = (doc: PDFKit.PDFDocument) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

/** Closes the document and resolves with its bytes (listeners were attached by `collect`). */
const finish = (doc: PDFKit.PDFDocument, result: Promise<Buffer>) => {
  doc.end();
  return result;
};

/** 2024-10-08 08:10:13 on the Kigali clock. */
export const kigaliStamp = (date: Date = new Date()) =>
  `${toKigaliIsoDate(date)} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date)}`;

/** 37000 → "37,000", 5644.07 → "5,644.07", 0 → "0" (the X and Z reports drop empty decimals). */
export const amountText = (value: Decimal.Value) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** Always two decimals: "0.00", "1,525.42". */
export const fixedText = (value: Decimal.Value) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ---------- X and Z reports (portrait) ---------- */
export type XzPdfInput = {
  data: XZReportData;
  /** methodCd → name, e.g. "01" → "CASH". */
  methodNames: Map<string, string>;
  /** The company name for the footer. */
  generatedAt: Date;
};

type Row = { label: string; value?: string; nested?: { head: string[]; rows: string[][] } };

export function xzRows(data: XZReportData, names: Map<string, string>): Row[] {
  const name = (cd: string) => names.get(cd) ?? cd;
  const methods = data.paymentsByMethod;
  const money = (value: string) => `${amountText(value)} RWF`;
  const byGroup = Object.values(data.nsTotalByGroup).reduce((sum, value) => sum.plus(value), new Decimal(0));
  const split = { head: ['Payment', 'Amount(NS)', 'Amount(NR)'], rows: methods.map((m) => [name(m.methodCd), money(m.sales), money(m.refunds)]) };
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

/** The header lines: who, which system and machine, which report and when (CIS §18.1.1–4, §19.1.1–4). */
export function xzHeader(data: XZReportData, dateText: string): [string, string][] {
  return [
    ['Trade Name:', data.tradeName],
    ['TIN:', data.tin],
    ['CIS:', data.cisDesignation],
    ['MRC:', data.mrc],
    ['Report:', data.reportType === 'Z' ? `Z daily report${data.reportNo ? ` #${data.reportNo}` : ''}` : 'X daily report'],
    ['Date:', `${dateText} (made ${kigaliStamp(new Date(data.generatedAt))})`],
  ];
}

/** The X or Z report as a PDF on RRA's portrait template. */
export async function renderXzPdf(input: XzPdfInput): Promise<Buffer> {
  const { rra } = await invoiceAssets();
  const { data } = input;
  const title = `${data.reportType} Report`;
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: title, Author: data.tradeName } });
  const result = collect(doc);
  const W = doc.page.width;
  const H = doc.page.height;
  const left = 34;
  const inner = W - 2 * left; // 527
  const tableX = 49;
  const col1 = 311;
  const col2 = 185;
  const day = (iso: string) => toKigaliIsoDate(new Date(iso));
  const from = new Date(data.periodFrom);
  const dateText =
    data.reportType === 'Z' || from.getTime() < 946_684_800_000 || day(data.periodFrom) === day(data.periodTo)
      ? day(data.periodTo)
      : `${day(data.periodFrom)} - ${day(data.periodTo)}`;

  const page = () => {
    doc.rect(left, left, inner, H - 2 * left).fill(PAGE_GREY);
    doc.rect(left, left, inner, 61).fill(BROWN);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18).text(title, left, left + 21, { width: inner, align: 'center', lineBreak: false });
    // RRA badge on a white disc, so that it reads on the brown header.
    // The picture has a white ground, so it is sized to sit inside the disc.
    doc.circle(left + inner - 34, left + 30.5, 27).fill('#FFFFFF');
    doc.image(rra.png, left + inner - 53, left + 11.5, { width: 38, height: 38 });
    doc.rect(left, H - left - 59, inner, 59).fill(BROWN);
    doc.fillColor('#FFFFFF').font('Helvetica').fontSize(9).text(`© ${new Date().getUTCFullYear()} ${data.tradeName}. All Rights Reserved.`, left, H - left - 38, { width: inner, align: 'center', lineBreak: false });
    doc.fontSize(6.5).text(`Generated on: ${kigaliStamp(input.generatedAt)}`, left, H - left - 22, { width: inner, align: 'center', lineBreak: false });
    doc.fillColor('#000000');
  };
  page();

  const info = xzHeader(data, dateText);
  let y = left + 61 + 25;
  for (const [label, value] of info) {
    doc.font('Helvetica-Bold').fontSize(9);
    const labelWidth = doc.widthOfString(label);
    doc.text(label, tableX, y, { lineBreak: false });
    doc.font('Helvetica').text(` ${value}`, tableX + labelWidth, y, { lineBreak: false });
    y += 14.74;
  }
  y += 11;
  doc.fillColor(BROWN).font('Helvetica-Bold').fontSize(10.5).text('All Transactions', left, y, { width: inner, align: 'center', lineBreak: false });
  y += 25;
  doc.fillColor('#000000');

  const line = (x1: number, y1: number, x2: number, y2: number, dash?: number) => {
    doc.save().lineWidth(0.75).strokeColor(dash ? '#BBBBBB' : GRID);
    if (dash) doc.dash(dash, { space: dash });
    doc.moveTo(x1, y1).lineTo(x2, y2).stroke().restore();
  };
  const cell = (x: number, top: number, w: number, h: number) => {
    line(x, top, x + w, top);
    line(x, top, x, top + h);
    line(x + w, top, x + w, top + h);
    line(x, top + h, x + w, top + h);
  };
  // Header row.
  doc.rect(tableX, y, col1, 23).fill(ORANGE);
  doc.rect(tableX + col1, y, col2, 23).fill(ORANGE);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9).text('Description', tableX + 6, y + 8, { lineBreak: false });
  doc.text('Amount (RWF)', tableX + col1 + 6, y + 8, { lineBreak: false });
  doc.fillColor('#000000');
  cell(tableX, y, col1, 23);
  cell(tableX + col1, y, col2, 23);
  y += 23;

  const bottom = H - left - 59 - 12;
  const rows = xzRows(data, input.methodNames);
  // The template is one page: with many payment methods the rows tighten before the table runs onto a second page.
  const sizes = (compact: boolean) => ({ base: compact ? 19 : 24, head: compact ? 20 : 24, step: compact ? 11 : 14, tail: compact ? 6 : 8 });
  const heightOf = (row: Row, compact: boolean) => {
    const size = sizes(compact);
    const labelHeight = doc.font('Helvetica').fontSize(9).heightOfString(row.label, { width: col1 - 12 });
    return Math.max(row.nested ? size.head + row.nested.rows.length * size.step + size.tail : size.base, labelHeight + (compact ? 9 : 14));
  };
  const compact = y + rows.reduce((sum, row) => sum + heightOf(row, false), 0) > bottom;
  const step = sizes(compact).step;
  for (const row of rows) {
    const labelHeight = doc.font('Helvetica').fontSize(9).heightOfString(row.label, { width: col1 - 12 });
    const height = heightOf(row, compact);
    if (y + height > bottom) {
      doc.addPage();
      page();
      y = left + 61 + 18;
    }
    cell(tableX, y, col1, height);
    cell(tableX + col1, y, col2, height);
    doc.font('Helvetica').fontSize(9).fillColor('#000000').text(row.label, tableX + 6, y + (height - labelHeight) / 2, { width: col1 - 12 });
    if (row.value !== undefined) {
      doc.text(row.value, tableX + col1 + 6, y + 8, { width: col2 - 12, lineBreak: false });
    } else if (row.nested) {
      const boxX = tableX + col1 + 8;
      const boxW = col2 - 16;
      const boxY = y + 6;
      const boxH = height - 12;
      doc.save().lineWidth(0.75).strokeColor('#BBBBBB').dash(2, { space: 2 }).rect(boxX, boxY, boxW, boxH).stroke().restore();
      const widths = [boxW * 0.34, boxW * 0.33, boxW * 0.33];
      const xs = widths.map((_, i) => boxX + widths.slice(0, i).reduce((a, b) => a + b, 0));
      doc.font('Helvetica-Bold').fontSize(7);
      row.nested.head.forEach((text, i) => doc.text(text, xs[i]!, boxY + 4, { width: widths[i]!, align: 'center', lineBreak: false }));
      doc.font('Helvetica').fontSize(7);
      row.nested.rows.forEach((cells, r) => cells.forEach((text, i) => doc.text(text, xs[i]!, boxY + (compact ? 14 : 17) + r * step, { width: widths[i]!, align: 'center', lineBreak: false })));
    }
    y += height;
  }
  return finish(doc, result);
}

/* ---------- Landscape list reports (sales, purchases, PLU, imports) ---------- */
export type ListColumn = { label: string; weight: number };
export type ListPdfInput = {
  /** "SALES REPORT", "Purchases REPORT" … */
  title: string;
  tradeName: string;
  tin: string;
  /** "2024-09-23 - 2024-09-27" */
  dateRange: string;
  columns: ListColumn[];
  /** One string per cell; a newline starts a new line inside the cell. */
  rows: string[][];
  /** A grey total row: label across the first `labelSpan` columns, then the cells for the rest. */
  totals?: { label: string; labelSpan: number; cells: string[] };
  generatedAt: Date;
  /** Lines under "Generated on" (the PLU template names the system). */
  footerLines?: string[];
  /** A line under the date: "Last request date: 2026-12-15 18:30:00" (purchases and imports pulled from RRA). */
  lastRequest?: string;
};

/** A landscape list report on RRA's template: bold title, bold company block, brown-grey header, bordered centred cells. */
export async function renderListPdf(input: ListPdfInput): Promise<Buffer> {
  const { rra } = await invoiceAssets();
  const doc = new PDFDocument({ size: [841.89, 595.28], margin: 0, info: { Title: input.title, Author: input.tradeName } });
  const result = collect(doc);
  const W = 841.89;
  const H = 595.28;
  const left = 49;
  const tableW = W - 2 * left;
  const pad = 5;
  const lineH = 9.5;
  const bottom = H - 60;
  // No cell wraps at a space: the columns take the width their longest line needs, at the largest font (8 down to
  // 5.5 pt) that fits the page. Only when even 5.5 pt does not fit do the template's column weights (and wrapping) apply.
  const lines = (text: string) => text.split('\n');
  const natural = (size: number) =>
    input.columns.map((column, i) => {
      doc.font('Helvetica-Bold').fontSize(size);
      let widest = Math.max(...lines(column.label).map((line) => doc.widthOfString(line)));
      doc.font('Helvetica').fontSize(size);
      for (const row of input.rows) widest = Math.max(widest, ...lines(row[i] ?? '').map((line) => doc.widthOfString(line)));
      if (input.totals && i >= input.totals.labelSpan) {
        doc.font('Helvetica-Bold');
        widest = Math.max(widest, ...lines(input.totals.cells[i - input.totals.labelSpan] ?? '').map((line) => doc.widthOfString(line)));
      }
      return widest + 2 * pad + 2;
    });
  let fontSize = 8;
  let fitted: number[] | null = null;
  for (let size = 8; size >= 5.5; size -= 0.5) {
    const need = natural(size);
    const sum = need.reduce((x, y) => x + y, 0);
    if (sum <= tableW) {
      fontSize = size;
      fitted = need.map((width) => width + ((tableW - sum) * width) / sum);
      break;
    }
  }
  if (!fitted) {
    fontSize = 6.5;
    const total = input.columns.reduce((sum, c) => sum + c.weight, 0);
    fitted = input.columns.map((c) => (c.weight / total) * tableW);
  }
  const colWidths: number[] = fitted;
  const xs = colWidths.map((_, i) => left + colWidths.slice(0, i).reduce((x, y) => x + y, 0));

  const header = (y: number) => {
    doc.font('Helvetica-Bold').fontSize(fontSize);
    const h = Math.max(...input.columns.map((c, i) => doc.heightOfString(c.label, { width: colWidths[i]! - 2 * pad, align: 'center' }))) + 14;
    input.columns.forEach((c, i) => {
      doc.rect(xs[i]!, y, colWidths[i]!, h).fillAndStroke(LIST_HEAD, '#000000');
      doc.fillColor('#FFFFFF').text(c.label, xs[i]! + pad, y + (h - doc.heightOfString(c.label, { width: colWidths[i]! - 2 * pad, align: 'center' })) / 2, { width: colWidths[i]! - 2 * pad, align: 'center' });
    });
    doc.fillColor('#000000');
    return y + h;
  };

  doc.image(rra.png, W - left - 56, 40, { width: 56, height: 56 });
  doc.font('Helvetica-Bold').fontSize(14).text(input.title, 0, 58, { width: W, align: 'center', lineBreak: false });
  doc.fontSize(11);
  doc.text(input.tradeName, left, 84, { lineBreak: false });
  doc.text(`TIN: ${input.tin}`, left, 103, { lineBreak: false });
  doc.text(`Date: ${input.dateRange}`, left, 122, { lineBreak: false });
  if (input.lastRequest) doc.text(input.lastRequest, left, 141, { lineBreak: false });
  let y = header(input.lastRequest ? 166 : 147);

  const drawRow = (cells: string[], fill?: string, bold = false, spans?: { from: number; to: number; text: string }) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
    const heights = cells.map((text, i) => doc.heightOfString(text || ' ', { width: colWidths[i]! - 2 * pad, align: 'center', lineGap: 1 }));
    const h = Math.max(lineH + 2 * pad, ...heights.map((x) => x + 2 * pad));
    if (y + h > bottom) {
      doc.addPage({ size: [841.89, 595.28], margin: 0 });
      y = header(40);
    }
    cells.forEach((text, i) => {
      if (spans && i > spans.from && i <= spans.to) return;
      const wide = spans && i === spans.from ? xs[spans.to]! + colWidths[spans.to]! - xs[i]! : colWidths[i]!;
      doc.rect(xs[i]!, y, wide, h).fillAndStroke(fill ?? '#FFFFFF', '#000000');
      const t = spans && i === spans.from ? spans.text : text;
      doc.fillColor('#000000').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize).text(t, xs[i]! + pad, y + (h - doc.heightOfString(t || ' ', { width: wide - 2 * pad, align: 'center', lineGap: 1 })) / 2, { width: wide - 2 * pad, align: 'center', lineGap: 1 });
    });
    y += h;
  };
  for (const row of input.rows) drawRow(row);
  if (input.totals) {
    const cells = input.columns.map((_, i) => (i < input.totals!.labelSpan ? '' : (input.totals!.cells[i - input.totals!.labelSpan] ?? '')));
    drawRow(cells, TOTAL_ROW, true, { from: 0, to: input.totals.labelSpan - 1, text: input.totals.label });
  }
  y += 36;
  if (y > H - 50) {
    doc.addPage({ size: [841.89, 595.28], margin: 0 });
    y = 40;
  }
  doc.font('Helvetica').fontSize(9).fillColor('#000000').text(`Generated on: ${kigaliStamp(input.generatedAt)}`, 0, y, { width: W, align: 'center', lineBreak: false });
  (input.footerLines ?? []).forEach((text, i) => doc.text(text, 0, y + 20 + i * 14, { width: W, align: 'center', lineBreak: false }));
  return finish(doc, result);
}
