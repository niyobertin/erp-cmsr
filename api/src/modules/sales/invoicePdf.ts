/**
 * A4 and 80 mm invoice PDFs (CMSR-61), following the layouts in `invoice-templete/`.
 *
 * The invoice data is the same ReceiptInput that produces the journaled receipt; only the layout
 * changes. Company details, items, tax rates, payments, SDC data and the QR come from the invoice and
 * the RRA data — nothing is hardcoded. The logos are the company's own (none when it has not set one) and the RRA badge.
 */
import PDFDocument from 'pdfkit';
import type { ReceiptInput } from '@cmsr/receipt-renderer';
import { dash4, money2, type InvoiceFormat } from '@cmsr/receipt-renderer';
import { quantity } from '@cmsr/shared';
import { invoiceAssets } from './invoiceAssets.js';

const isRefund = (label: string) => label === 'NR' || label === 'CR' || label === 'TR';
const isSigned = (label: string) =>
  label === 'NS' || label === 'NR' || label === 'CS' || label === 'CR';
const TITLES: Partial<Record<string, string>> = {
  CS: 'COPY',
  CR: 'COPY',
  TS: 'TRAINING MODE',
  TR: 'TRAINING MODE',
  PS: 'PROFORMA',
};

function kigali(date: Date): { date: string; time: string } {
  const local = new Date(date.getTime() + 2 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    date: `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${local.getUTCFullYear()}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`,
  };
}

function qty(value: ReceiptInput['lines'][number]['qty']): string {
  const rounded = quantity(value.toString()).abs();
  return rounded.lessThan(1) || !rounded.times(100).isInteger()
    ? rounded.toFixed(3)
    : rounded.toFixed(2);
}

type Op =
  | {
      t: 'text';
      text: string;
      x: number;
      y: number;
      size: number;
      bold?: boolean;
      width?: number;
      align?: 'left' | 'center' | 'right';
      /** Extra space between letters, as the approved samples set their titles. */
      spacing?: number;
    }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; dash?: [number, number]; weight?: number }
  | { t: 'rect'; x: number; y: number; w: number; h: number }
  | { t: 'image'; data: Buffer; x: number; y: number; w: number; h: number }
  | { t: 'page' };

/** Sizes read from the approved sample invoices. */
const A4_TITLE = 9.5;
const A4_BIG_TITLE = 13;
const A4_WARNING = 15;

const line = (ops: Op[], x1: number, y1: number, x2: number, y2: number, dash?: [number, number]) =>
  ops.push({ t: 'line', x1, y1, x2, y2, ...(dash ? { dash } : {}) });

function companyBlock(
  input: ReceiptInput,
  cx: number,
  ops: Op[],
  startY: number,
  width: number,
): number {
  let y = startY;
  ops.push({
    t: 'text',
    text: input.company.tradeName,
    x: cx - width / 2,
    y,
    width,
    align: 'center',
    size: 7.2,
    bold: true,
  });
  y += 10.2;
  for (const row of [
    ...input.company.address.map((entry) => entry?.trim()).filter(Boolean),
    input.company.phone?.trim() ? `TEL: ${input.company.phone.trim()}` : null,
    input.company.email?.trim() ? `EMAIL: ${input.company.email.trim()}` : null,
    `TIN: ${input.company.tin}`,
  ]) {
    if (!row) continue;
    ops.push({ t: 'text', text: row, x: cx - width / 2, y, width, align: 'center', size: 6.3 });
    y += 7.5;
  }
  return y;
}

/**
 * A4 title block at the places of the approved samples. `shift` moves it down for a company with a
 * longer header than the samples'. Returns where it ends.
 */
function titleOps(input: ReceiptInput, ops: Op[], cx: number, shift: number, width: number): number {
  const title = TITLES[input.label];
  const refund = isRefund(input.label);
  const put = (text: string, y: number, size: number, bold: boolean, spacing = 0) =>
    ops.push({ t: 'text', text, x: cx - width / 2, y: y + shift, width, align: 'center', size, bold, spacing });
  if (title) {
    const big = refund || title === 'TRAINING MODE';
    const top = refund ? 59.2 : big ? 82.2 : 87.5;
    put(title, top, big ? A4_BIG_TITLE : A4_TITLE, true, 1.7);
  }
  if (refund) {
    if (title) put('REFUND', 75.5, 6.8, true, 1.2);
    else put('REFUND', 72.5, A4_TITLE, true, 1.7);
    if (input.refOriginalSdcReceiptNo)
      put(`REF. NORMAL RECEIPT#: ${input.refOriginalSdcReceiptNo}`, title ? 84.3 : 87.3, 5.6, false);
    put('REFUND IS APPROVED ONLY FOR ORIGINAL SALES RECEIPT', title ? 90.8 : 94.8, 5.8, true);
  }
  return 102 + shift;
}

/** The totals box of both sizes, worded as on the approved samples: "Total B-18.00%", "Total Tax". */
function totalRows(input: ReceiptInput): { label: string; amount: string; bold: boolean }[] {
  const refund = isRefund(input.label);
  const used = new Set(input.lines.map((entry) => entry.taxLabel.trim().charAt(0).toUpperCase()));
  const byCode = new Map(input.activeRates.map((rate) => [rate.code, rate]));
  const row = (label: string, amount: string) => ({ label, amount, bold: false });
  const taxable: ReturnType<typeof row>[] = [];
  const taxes: ReturnType<typeof row>[] = [];
  for (const code of ['A', 'B', 'C', 'D'] as const) {
    const rate = byCode.get(code);
    if (!rate) continue;
    const percent = Number(rate.rate.toString());
    if (percent <= 0 && !used.has(code)) continue;
    // RRA names tax A "A-EX" or "EX"; the letter is printed once either way.
    const name = code === 'A' ? rate.name?.trim().replace(/^A-/, '') || 'EX' : `${percent.toFixed(2)}%`;
    taxable.push(row(`Total ${code}-${name}`, money2(input.totals[`taxblAmt${code}`], refund)));
    if (percent > 0)
      taxes.push(row(`Total Tax ${code}`, money2(input.totals[`taxAmt${code}`], refund)));
  }
  return [
    row('Total', money2(input.totals.totAmt, refund)),
    ...taxable,
    ...taxes,
    row('Total Tax', money2(input.totals.totTaxAmt, refund)),
    ...input.payments.map((payment) => row(payment.label, money2(payment.amount, refund))),
    row('Items Number', String(input.lines.length)),
  ];
}

/** A4 sheet ops. */
function a4Ops(
  input: ReceiptInput,
  qr: Buffer | null,
  companyLogo: Buffer | null,
  rraLogo: Buffer,
): { ops: Op[]; height: number } {
  const W = 595.28;
  const H = 841.89;
  const cx = W / 2;
  const right = 570;
  const ops: Op[] = [];
  const refund = isRefund(input.label);
  const signed = isSigned(input.label);
  const sdc = input.sdc;
  const sdcAt = sdc ? kigali(sdc.date) : null;
  const cisAt = kigali(input.cis.date);

  if (companyLogo) ops.push({ t: 'image', data: companyLogo, x: 25, y: 20, w: 64, h: 64 });
  ops.push({ t: 'image', data: rraLogo, x: 507, y: 19, w: 62, h: 62 });
  const title = TITLES[input.label];
  const companyEnd = companyBlock(input, cx, ops, 20, 300);
  // The samples' header is a name and four lines; each further line pushes the rest down.
  const titleEnd = titleOps(input, ops, cx, Math.max(0, companyEnd - 60.5), 400);
  // Titles and a long address take more room than the template left: everything above the table moves down.
  const down = Math.max(0, titleEnd + 2 - 104);
  line(ops, 25, 104 + down, right, 104 + down, [2, 1.5]);

  ops.push({ t: 'text', text: 'INVOICE TO', x: 25, y: 106.5 + down, size: 5.7, bold: true });
  ops.push({ t: 'rect', x: 25, y: 118 + down, w: 151, h: 29 });
  const client = input.client ?? {};
  const wholesale = input.wholesale ?? {};
  const clientRows = [
    ['TIN   :', client.tin ?? ''],
    ['Name  :', client.name ?? ''],
    ['Phone :', client.mobile ?? ''],
    // CMSR-55 wholesale fields: the buyer's purchase code (B2B) and, on credit, the due date and terms.
    ...(wholesale.purchaseCode ? [['Code  :', wholesale.purchaseCode]] : []),
  ];
  // The box is 29 pt high: three rows keep the classic 8 pt pitch, four rows tighten to 6.5 pt.
  const clientPitch = clientRows.length > 3 ? 6.5 : 8;
  clientRows.forEach(([label, value], index) => {
    ops.push({
      t: 'text',
      text: `${label} ${value}`.trimEnd(),
      x: 30,
      y: 119.3 + down + index * clientPitch,
      size: 5.5,
      width: 141,
    });
  });
  ops.push({ t: 'rect', x: 447, y: 118 + down, w: 123, h: 29 });
  const invoiceRows: { text: string; bold?: boolean }[] = [
    { text: `INVOICE NO : ${input.cis.receiptNo}`, bold: true },
    { text: `Date : ${cisAt.date}` },
    ...(wholesale.dueDate ? [{ text: `Due date : ${wholesale.dueDate}` }] : []),
    ...(wholesale.dueDate && wholesale.paymentTermDays != null
      ? [{ text: `Terms : ${wholesale.paymentTermDays} day${wholesale.paymentTermDays === 1 ? '' : 's'}` }]
      : []),
  ];
  if (invoiceRows.length === 2) {
    // Unchanged layout of a normal invoice.
    ops.push({ t: 'text', text: invoiceRows[0]!.text, x: 452, y: 121 + down, size: 5.4, bold: true, width: 113 });
    ops.push({ t: 'text', text: invoiceRows[1]!.text, x: 452, y: 133.3 + down, size: 5.6, width: 113 });
  } else {
    invoiceRows.forEach((row, index) => {
      ops.push({
        t: 'text',
        text: row.text,
        x: 452,
        y: 119.3 + down + index * 6.5,
        size: row.bold ? 5.4 : 5.5,
        bold: row.bold,
        width: 113,
      });
    });
  }

  // Item table: header fixed at 152, body to 622; further pages repeat the header.
  const header = ['#', 'Item Code', 'Item Description', 'Qty', 'Tax', 'Unit Price', 'Total Price'];
  const columns = [25, 47, 139, 271, 314, 357, 447, 570];
  const aligns: ('center' | 'left' | 'right')[] = [
    'center',
    'left',
    'left',
    'center',
    'center',
    'right',
    'right',
  ];
  const rowsTotal = totalRows(input);
  const totalsHeight = rowsTotal.length * 14;
  // The totals must end above the footer: a taller block shortens the table.
  const up = Math.max(0, totalsHeight - 98);
  const totalsTop = 649 - up;
  const tableTop = 152 + down;
  // The warning of a non-official receipt sits in its own band under the table.
  const tableBottom = 622 - up;
  const capacity = Math.floor((tableBottom - tableTop - 25) / 18);
  const drawTable = (rows: ReceiptInput['lines'], first: boolean) => {
    ops.push({ t: 'rect', x: 25, y: tableTop, w: right - 25, h: tableBottom - tableTop });
    line(ops, 25, tableTop + 22, right, tableTop + 22);
    for (let index = 1; index < columns.length - 1; index += 1)
      line(ops, columns[index]!, tableTop, columns[index]!, tableBottom);
    header.forEach((text, index) => {
      const left = columns[index]!;
      const width = columns[index + 1]! - left;
      // Money headings are centred over their right-aligned figures.
      const align = index >= 5 ? 'center' : aligns[index];
      ops.push({
        t: 'text',
        text,
        x: left + (align === 'left' ? 3 : 2),
        y: tableTop + 4.6,
        width: width - 4,
        align,
        size: 6.3,
        bold: true,
      });
    });
    rows.forEach((entry, index) => {
      const y = tableTop + 25.2 + index * 18;
      const discount = entry.discountRate !== undefined && entry.discountRate.toString() !== '0';
      const values = [
        String((first ? 0 : capacity) + index + 1),
        entry.itemCd ?? '',
        entry.name,
        qty(entry.qty),
        entry.taxLabel.trim(),
        money2(entry.unitPrice),
        money2(entry.total, refund),
      ];
      values.forEach((text, column) => {
        const left = columns[column]!;
        const width = columns[column + 1]! - left;
        ops.push({
          t: 'text',
          text,
          x: left + 3,
          y,
          width: width - 6,
          align: aligns[column],
          size: 6.1,
        });
      });
      if (discount) {
        const percent = entry.discountRate!.toString().replace(/\.?0+$/, '');
        ops.push({ t: 'text', text: `discount -${percent}%`, x: 142, y: y + 6.4, size: 6.1 });
      }
    });
  };
  const rows = [...input.lines];
  drawTable(rows.slice(0, capacity), true);
  for (let index = capacity; index < rows.length; index += capacity) {
    ops.push({ t: 'page' });
    drawTable(rows.slice(index, index + capacity), false);
  }

  if (title) {
    line(ops, 25, tableBottom + 3, right, tableBottom + 3, [2, 1.5]);
    ops.push({
      t: 'text',
      text: 'THIS IS NOT AN OFFICIAL RECEIPT',
      x: 25,
      y: tableBottom + 0.4,
      width: right - 25,
      align: 'center',
      size: A4_WARNING,
      bold: true,
      spacing: 0.3,
    });
    line(ops, 25, tableBottom + 20, right, tableBottom + 20, [2, 1.5]);
  }

  // SDC block, QR and totals. Positions are those of the approved samples: under a warning the
  // block sits 2 pt higher, and without signature lines everything after them closes up.
  const lift = title ? 2 : 0;
  const hasSignature = signed && Boolean(sdc?.internalData || sdc?.signature);
  const gap = hasSignature ? 0 : 20;
  const small = (text: string, y: number) => ops.push({ t: 'text', text, x: 25, y: y - lift, size: 5.2 });
  const rule = (y: number) => line(ops, 25, y - lift, 176, y - lift, [2, 1.5]);
  ops.push({ t: 'text', text: 'SDC INFORMATION', x: 25, y: 648 - lift, size: 5.4, bold: true });
  if (sdcAt) {
    rule(661);
    small(`Date: ${sdcAt.date} Time: ${sdcAt.time}`, 663);
    small(`SDC ID: ${sdc!.sdcId}`, 673);
    small(`RECEIPT NUMBER: ${sdc!.rcptNo}/${sdc!.totRcptNo} ${input.label}`, 683);
    if (signed && sdc?.internalData) small(`Internal Data:${dash4(sdc.internalData)}`, 693);
    if (signed && sdc?.signature) small(`Receipt Signature:${dash4(sdc.signature)}`, 703);
  }
  rule(716 - gap);
  small(`RECEIPT NUMBER: ${input.cis.receiptNo}`, 719 - gap);
  small(`DATE: ${cisAt.date} TIME: ${cisAt.time}`, 728 - gap);
  small(`MRC: ${input.cis.mrc}`, 737 - gap);

  if (qr) ops.push({ t: 'image', data: qr, x: 267, y: 655, w: 62, h: 62 });

  ops.push({ t: 'rect', x: 341, y: totalsTop, w: 229, h: totalsHeight });
  line(ops, 477, totalsTop, 477, totalsTop + totalsHeight);
  rowsTotal.forEach((row, index) => {
    const top = totalsTop + index * 14;
    if (index > 0) line(ops, 341, top, 570, top);
    ops.push({
      t: 'text',
      text: row.label,
      x: 347,
      y: top + 2.5,
      size: 5.5,
      bold: row.bold,
      width: 125,
    });
    ops.push({
      t: 'text',
      text: row.amount,
      x: 477,
      y: top + 2.5,
      size: 5.5,
      width: 88,
      align: 'right',
    });
  });

  // Never draw over a tall totals box.
  const foot = Math.max(753 - lift - gap, totalsTop + totalsHeight + 6);
  line(ops, 25, foot, right, foot, [2, 1.5]);
  const centred = { x: 25, width: right - 25, align: 'center' as const };
  ops.push({ t: 'text', text: 'THANK YOU', ...centred, y: foot + 1.6, size: 6.4, bold: true });
  ops.push({ t: 'text', text: 'Thank you for your business.', ...centred, y: foot + 11.2, size: 5.8 });
  ops.push({
    t: 'text',
    text: `${input.cis.version} Powered by RRA VSDC EBM 2.1.`,
    x: 25,
    y: (hasSignature ? 774.5 : 771) - lift / 2,
    size: 5.1,
  });
  return { ops, height: H };
}

/**
 * 80 mm invoice ops, laid out to the approved 80 mm samples: a plain receipt with dashed rules and no
 * boxes. The distances are the samples' own. The page grows with the content.
 */
function mm80Ops(
  input: ReceiptInput,
  qr: Buffer | null,
  companyLogo: Buffer | null,
  rraLogo: Buffer,
): { ops: Op[]; height: number } {
  const W = 226.77;
  const right = 216.77;
  const ops: Op[] = [];
  const refund = isRefund(input.label);
  const signed = isSigned(input.label);
  const sdc = input.sdc;
  const sdcAt = sdc ? kigali(sdc.date) : null;
  const cisAt = kigali(input.cis.date);
  const title = TITLES[input.label];
  const training = title === 'TRAINING MODE';
  let y = 39.2;

  type Style = { size?: number; bold?: boolean; align?: 'center' };
  const text = (value: string, style: Style = {}) =>
    ops.push({
      t: 'text',
      text: value,
      x: 10,
      y,
      width: right - 10,
      size: style.size ?? 6.2,
      bold: style.bold,
      align: style.align,
    });
  const centred = (value: string, size = 6.4, bold = false) => text(value, { size, bold, align: 'center' });
  const pair = (label: string, amount: string, bold = false) => {
    ops.push({ t: 'text', text: label, x: 10, y, size: 6.2, bold });
    ops.push({ t: 'text', text: amount, x: 110, y, width: right - 110, align: 'right', size: 6.2, bold });
  };
  // The 80 mm samples draw their rules 1 pt thick, heavier than on A4.
  const rule = () => ops.push({ t: 'line', x1: 10, y1: y, x2: right, y2: y, dash: [1.5, 1.2], weight: 1 });

  if (companyLogo) ops.push({ t: 'image', data: companyLogo, x: 10, y: 10, w: 28, h: 28 });
  ops.push({ t: 'image', data: rraLogo, x: 188.77, y: 10, w: 28, h: 28 });
  centred(input.company.tradeName, 7.5, true);
  y = 48.9;
  for (const entry of [
    ...input.company.address.map((value) => value?.trim()).filter(Boolean),
    input.company.phone?.trim() ? `TEL: ${input.company.phone.trim()}` : null,
    input.company.email?.trim() ? `EMAIL: ${input.company.email.trim()}` : null,
    `TIN: ${input.company.tin}`,
  ]) {
    if (!entry) continue;
    centred(entry);
    y += 7.75;
  }
  y -= 0.5;

  if (title) {
    centred(title, training ? 13 : 12, true);
    y += refund ? 15.1 : 17.1;
  }
  if (refund) {
    centred('REFUND', title ? 8 : 12, true);
    y += title ? 10.4 : 17.1;
    if (input.refOriginalSdcReceiptNo) {
      centred(`REF. NORMAL RECEIPT#: ${input.refOriginalSdcReceiptNo}`);
      y += 8.8;
    }
  }
  y += title || refund ? 3 : 4.5;
  rule();
  y += 3;
  if (refund) {
    y -= 0.4;
    centred('REFUND IS APPROVED ONLY FOR ORIGINAL SALES RECEIPT', 6.4, true);
    y += 8.1;
  }

  const client = input.client ?? {};
  for (const entry of [
    `Client: ${client.name ?? ''}`,
    `Client TIN: ${client.tin ?? ''}`,
    `Client Tel: ${client.mobile ?? ''}`,
  ]) {
    centred(entry);
    y += 7.75;
  }
  y += 4;
  rule();
  y += 4;

  for (const entry of input.lines) {
    text(entry.name, { size: 6.3 });
    y += 7.7;
    const total = `${money2(entry.total, refund)}${entry.taxLabel.trim()}`;
    pair(`${money2(entry.unitPrice)}x ${qty(entry.qty)}`, total);
    y += 9.2;
    if (entry.discountRate !== undefined && entry.discountRate.toString() !== '0') {
      y -= 1.5;
      const percent = entry.discountRate.toString().replace(/\.?0+$/, '');
      pair(`discount -${percent}%`, money2(entry.total, refund));
      y += 9.2;
    }
  }
  y += 3.7;
  rule();

  if (title) {
    const size = training ? 13 : 12.4;
    y += 0.4;
    centred('THIS IS NOT AN OFFICIAL ', size, true);
    y += size * 1.05;
    centred('RECEIPT', size, true);
    y += size * 1.67;
    rule();
  }

  // TOTAL and the tax lines, then the payments and the item count.
  const rows = totalRows(input);
  const split = rows.length - input.payments.length - 1;
  y += 2.7;
  rows.slice(0, split).forEach((row, index) => {
    pair(row.label.toUpperCase(), row.amount, index === 0);
    y += 9;
  });
  y += 4.3;
  rule();
  y += 3.1;
  for (const row of rows.slice(split)) {
    pair(row.label.toUpperCase(), row.amount);
    y += 9;
  }
  y += 3.9;
  rule();
  y += 3.9;

  centred('SDC INFORMATION', 5.6, true);
  y += 8.05;
  if (sdcAt) {
    const rows = [
      `Date: ${sdcAt.date} Time: ${sdcAt.time}`,
      `SDC ID: ${sdc!.sdcId}`,
      `RECEIPT NUMBER: ${sdc!.rcptNo}/${sdc!.totRcptNo} ${input.label}`,
      ...(signed && sdc?.internalData ? [`Internal Data:${dash4(sdc.internalData)}`] : []),
      ...(signed && sdc?.signature ? [`Receipt Signature:${dash4(sdc.signature)}`] : []),
    ];
    for (const row of rows) {
      text(row);
      y += 7.54;
    }
    y -= 7.54;
  }
  if (qr) {
    y += 12.47;
    ops.push({ t: 'image', data: qr, x: W / 2 - 27, y, w: 54, h: 54 });
    y += 60;
  } else y += 11.4;
  rule();
  y += 3.1;
  text(`RECEIPT NUMBER: ${input.cis.receiptNo}`);
  y += 7.55;
  text(`DATE: ${cisAt.date} TIME: ${cisAt.time}`);
  y += 7.53;
  text(`MRC: ${input.cis.mrc}`);
  y += 12.45;
  rule();
  y += 3.6;
  centred('THANK YOU', 6.4, true);
  y += 8.1;
  centred('Thank you for your business.');
  y += 12.3;
  centred(`${input.cis.version} Powered by RRA VSDC EBM 2.1.`, 4.6);
  y += 17.4;
  return { ops, height: Math.max(260, y) };
}

function renderPdf(width: number, height: number, ops: Op[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [width, height], margin: 0, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.addPage({ size: [width, height], margin: 0 });
    for (const op of ops) {
      if (op.t === 'page') {
        doc.addPage({ size: [width, height], margin: 0 });
      } else if (op.t === 'text') {
        // The approved samples seat their letters lower in the line than PDFKit does by default.
        const y = op.y + op.size * (op.bold ? 0.375 : 0.31);
        doc.font(op.bold ? 'Courier-Bold' : 'Courier').fontSize(op.size);
        if (op.width && op.align)
          doc.text(op.text, op.x, y, { width: op.width, align: op.align, characterSpacing: op.spacing ?? 0, lineBreak: false });
        else doc.text(op.text, op.x, y, { characterSpacing: op.spacing ?? 0, lineBreak: false });
      } else if (op.t === 'line') {
        doc.save();
        if (op.dash) doc.dash(op.dash[0], { space: op.dash[1] });
        doc.moveTo(op.x1, op.y1).lineTo(op.x2, op.y2).lineWidth(op.weight ?? 0.6).stroke();
        doc.undash();
        doc.restore();
      } else if (op.t === 'rect') {
        doc.rect(op.x, op.y, op.w, op.h).lineWidth(0.6).stroke();
      } else {
        doc.image(op.data, op.x, op.y, { width: op.w, height: op.h });
      }
    }
    doc.end();
  });
}

/** The invoice as a PDF in the requested paper format. */
export async function renderInvoicePdf(
  input: ReceiptInput,
  format: InvoiceFormat,
): Promise<Buffer> {
  const assets = await invoiceAssets();
  const companyLogo = input.company.logoUrl
    ? await logoBuffer(input.company.logoUrl)
    : null;
  const qr = isSigned(input.label) && input.sdc?.qr ? await qrPng(input.sdc.qr) : null;
  if (format === 'A4') {
    const { ops, height } = a4Ops(input, qr, companyLogo, assets.rra.png);
    return renderPdf(595.28, height, ops);
  }
  const { ops, height } = mm80Ops(input, qr, companyLogo, assets.rra.png);
  return renderPdf(226.77, height, ops);
}

async function logoBuffer(source: string): Promise<Buffer> {
  if (source.startsWith('data:')) return Buffer.from(source.split(',')[1] ?? '', 'base64');
  const response = await fetch(source);
  if (!response.ok) throw new Error(`Logo download failed: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function qrPng(payload: string): Promise<Buffer> {
  const { toQrImage } = await import('@cmsr/receipt-renderer');
  return Buffer.from(await toQrImage(payload, { size: 360 }));
}

/**
 * Every text block the invoice draws, in drawing order (images such as the QR code are not text). Used by
 * the golden check that an invoice carries all mandatory receipt fields (RRA #18, CMSR-55).
 */
export function invoiceTextBlocks(input: ReceiptInput, format: InvoiceFormat): string[] {
  const none = Buffer.alloc(0);
  const { ops } =
    format === 'A4' ? a4Ops(input, null, none, none) : mm80Ops(input, null, none, none);
  return ops.flatMap((op) => (op.t === 'text' ? [op.text] : []));
}
