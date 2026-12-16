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
    }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; dash?: [number, number] }
  | { t: 'rect'; x: number; y: number; w: number; h: number }
  | { t: 'image'; data: Buffer; x: number; y: number; w: number; h: number }
  | { t: 'watermark'; text: string }
  | { t: 'page' };

/** Size of COPY / TRAINING MODE / PROFORMA / REFUND and the warning: twice the amounts (CIS §11). */
const LARGE = 12.4;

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

function taxRows(input: ReceiptInput): { label: string; amount: string; bold: boolean }[] {
  const refund = isRefund(input.label);
  const used = new Set(input.lines.map((entry) => entry.taxLabel.trim().charAt(0).toUpperCase()));
  const byCode = new Map(input.activeRates.map((rate) => [rate.code, rate]));
  const rows: { label: string; amount: string; bold: boolean }[] = [];
  const taxes: { label: string; amount: string; bold: boolean }[] = [];
  for (const code of ['A', 'B', 'C', 'D'] as const) {
    const rate = byCode.get(code);
    if (!rate) continue;
    const positive = Number(rate.rate.toString()) > 0;
    if (!positive && !used.has(code)) continue;
    rows.push({
      label: `TOTAL ${code}-${rate.name?.trim() || `${rate.rate}%`}`,
      amount: money2(input.totals[`taxblAmt${code}`], refund),
      bold: false,
    });
    if (positive)
      taxes.push({
        label: `TOTAL TAX ${code}`,
        amount: money2(input.totals[`taxAmt${code}`], refund),
        bold: false,
      });
  }
  return [...rows, ...taxes];
}

function titleOps(input: ReceiptInput, ops: Op[], cx: number, y: number, width: number): number {
  const title = TITLES[input.label];
  const refund = isRefund(input.label);
  let top = y;
  if (title) {
    ops.push({
      t: 'text',
      text: title.split('').join(' '),
      x: cx - width / 2,
      y: top,
      width,
      align: 'center',
      size: LARGE,
      bold: true,
    });
    top += 14;
  }
  if (refund) {
    ops.push({
      t: 'text',
      text: 'R E F U N D',
      x: cx - width / 2,
      y: top,
      width,
      align: 'center',
      size: LARGE,
      bold: true,
    });
    top += 14.5;
    if (input.refOriginalSdcReceiptNo) {
      ops.push({
        t: 'text',
        text: `REF. NORMAL RECEIPT#: ${input.refOriginalSdcReceiptNo}`,
        x: cx - width / 2,
        y: top,
        width,
        align: 'center',
        size: 5.6,
      });
      top += 7.5;
    }
    ops.push({
      t: 'text',
      text: 'REFUND IS APPROVED ONLY FOR ORIGINAL SALES RECEIPT',
      x: cx - width / 2,
      y: top,
      width,
      align: 'center',
      size: 5.8,
      bold: true,
    });
    top += 7;
  }
  return top;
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
  const titleEnd = titleOps(input, ops, cx, Math.max(72.4, companyEnd), 400);
  // Titles and a long address take more room than the template left: everything above the table moves down.
  const down = Math.max(0, titleEnd + 2 - 104);
  if (title) ops.push({ t: 'watermark', text: title });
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
  const rowsTotal = [
    { label: 'Total', amount: money2(input.totals.totAmt, refund), bold: true },
    ...taxRows(input),
    ...input.payments.map((payment) => ({
      label: payment.label,
      amount: money2(payment.amount, refund),
      bold: false,
    })),
    { label: 'Items Number', amount: String(input.lines.length), bold: false },
  ];
  const totalsHeight = rowsTotal.length * 14;
  const warningHeight = title ? 34 : 0;
  // The totals (and the warning under them) must end above the footer: a taller block shortens the table.
  const up = Math.max(0, totalsHeight + warningHeight - 98);
  const totalsTop = 649 - up;
  const tableTop = 152 + down;
  const tableBottom = 622 - up;
  const capacity = Math.floor((tableBottom - tableTop - 25) / 19);
  const drawTable = (rows: ReceiptInput['lines'], first: boolean) => {
    ops.push({ t: 'rect', x: 25, y: tableTop, w: right - 25, h: tableBottom - tableTop });
    line(ops, 25, tableTop + 22, right, tableTop + 22);
    for (let index = 1; index < columns.length - 1; index += 1)
      line(ops, columns[index]!, tableTop, columns[index]!, tableBottom);
    header.forEach((text, index) => {
      const left = columns[index]!;
      const width = columns[index + 1]! - left;
      ops.push({
        t: 'text',
        text,
        x: left + 2,
        y: tableTop + 4.6,
        width: width - 4,
        align: aligns[index],
        size: 6.3,
        bold: true,
      });
    });
    rows.forEach((entry, index) => {
      const y = tableTop + 25.2 + index * 19;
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
          x: left + 2,
          y,
          width: width - 4,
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
    if (title) ops.push({ t: 'watermark', text: title });
    drawTable(rows.slice(index, index + capacity), false);
  }

  // SDC block, QR and totals.
  ops.push({ t: 'text', text: 'SDC INFORMATION', x: 25, y: 648, size: 5.4, bold: true });
  if (sdcAt) {
    line(ops, 25, 661, 176, 661, [2, 1.5]);
    ops.push({
      t: 'text',
      text: `Date: ${sdcAt.date} Time: ${sdcAt.time}`,
      x: 25,
      y: 663,
      size: 5.2,
    });
    ops.push({ t: 'text', text: `SDC ID: ${sdc!.sdcId}`, x: 25, y: 673, size: 5.2 });
    ops.push({
      t: 'text',
      text: `RECEIPT NUMBER: ${sdc!.rcptNo}/${sdc!.totRcptNo} ${input.label}`,
      x: 25,
      y: 683,
      size: 5.2,
    });
    if (signed && sdc?.internalData)
      ops.push({ t: 'text', text: `Internal Data:${dash4(sdc.internalData)}`, x: 25, y: 693, size: 5.2 });
    if (signed && sdc?.signature)
      ops.push({ t: 'text', text: `Receipt Signature:${dash4(sdc.signature)}`, x: 25, y: 703, size: 5.2 });
  }
  line(ops, 25, 716, 176, 716, [2, 1.5]);
  ops.push({ t: 'text', text: `RECEIPT NUMBER: ${input.cis.receiptNo}`, x: 25, y: 719, size: 5.2 });
  ops.push({
    t: 'text',
    text: `DATE: ${cisAt.date} TIME: ${cisAt.time}`,
    x: 25,
    y: 728,
    size: 5.2,
  });
  ops.push({ t: 'text', text: `MRC: ${input.cis.mrc}`, x: 25, y: 737, size: 5.2 });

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

  if (title) {
    ['THIS IS NOT AN', 'OFFICIAL RECEIPT'].forEach((text, index) =>
      ops.push({
        t: 'text',
        text,
        x: 341,
        y: totalsTop + totalsHeight + 5 + index * 14,
        width: 229,
        align: 'center',
        size: LARGE,
        bold: true,
      }),
    );
  }

  line(ops, 25, 753, right, 753, [2, 1.5]);
  ops.push({
    t: 'text',
    text: 'THANK YOU',
    x: 25,
    y: 754.6,
    width: right - 25,
    align: 'center',
    size: 6.4,
    bold: true,
  });
  ops.push({
    t: 'text',
    text: 'Thank you for your business.',
    x: 25,
    y: 764.2,
    width: right - 25,
    align: 'center',
    size: 5.8,
  });
  ops.push({
    t: 'text',
    text: `${input.cis.version} Powered by RRA VSDC EBM 2.1.`,
    x: 25,
    y: 774.5,
    size: 5.1,
  });
  return { ops, height: H };
}

/** 80 mm narrow invoice ops; the page height grows with the content. */
function mm80Ops(
  input: ReceiptInput,
  qr: Buffer | null,
  companyLogo: Buffer | null,
  rraLogo: Buffer,
): { ops: Op[]; height: number } {
  const W = 226.77;
  const cx = W / 2;
  const right = 216.77;
  const ops: Op[] = [];
  const refund = isRefund(input.label);
  const signed = isSigned(input.label);
  const sdc = input.sdc;
  const sdcAt = sdc ? kigali(sdc.date) : null;
  const cisAt = kigali(input.cis.date);
  const title = TITLES[input.label];
  let y = 10;

  if (companyLogo) ops.push({ t: 'image', data: companyLogo, x: 10, y: 10, w: 28, h: 28 });
  ops.push({ t: 'image', data: rraLogo, x: 188.77, y: 10, w: 28, h: 28 });
  ops.push({
    t: 'text',
    text: input.company.tradeName,
    x: 30,
    y: 39.2,
    width: 167,
    align: 'center',
    size: 7.5,
    bold: true,
  });
  y = 48.9;
  for (const row of [
    ...input.company.address.map((entry) => entry?.trim()).filter(Boolean),
    input.company.phone?.trim() ? `TEL: ${input.company.phone.trim()}` : null,
    input.company.email?.trim() ? `EMAIL: ${input.company.email.trim()}` : null,
    `TIN: ${input.company.tin}`,
  ]) {
    if (!row) continue;
    ops.push({ t: 'text', text: row, x: 10, y, width: right - 10, align: 'center', size: 6.4 });
    y += 7.7;
  }

  if (title) {
    ops.push({ t: 'watermark', text: title });
    ops.push({
      t: 'text',
      text: title,
      x: 10,
      y,
      width: right - 10,
      align: 'center',
      size: LARGE,
      bold: true,
    });
    y += 15;
  }
  if (refund) {
    ops.push({
      t: 'text',
      text: 'REFUND',
      x: 10,
      y,
      width: right - 10,
      align: 'center',
      size: LARGE,
      bold: true,
    });
    y += 15;
    if (input.refOriginalSdcReceiptNo) {
      ops.push({
        t: 'text',
        text: `REF. NORMAL RECEIPT#: ${input.refOriginalSdcReceiptNo}`,
        x: 10,
        y,
        width: right - 10,
        align: 'center',
        size: 6.4,
      });
      y += 7.6;
    }
    line(ops, 10, y + 6, right, y + 6, [1.5, 1.2]);
    y += 8;
    ops.push({
      t: 'text',
      text: 'REFUND IS APPROVED ONLY FOR ORIGINAL SALES RECEIPT',
      x: 10,
      y,
      width: right - 10,
      align: 'center',
      size: 6.4,
      bold: true,
    });
    y += 8.2;
  }
  line(ops, 10, y + 3, right, y + 3, [1.5, 1.2]);
  y += 5;

  const client = input.client ?? {};
  for (const [label, value] of [
    ['Client: ', client.name],
    ['Client TIN: ', client.tin],
    ['Client Tel: ', client.mobile],
  ] as [string, string | null | undefined][]) {
    if (!value) continue;
    ops.push({
      t: 'text',
      text: `${label}${value}`,
      x: 10,
      y,
      width: right - 10,
      align: 'center',
      size: 6.4,
    });
    y += 7.8;
  }
  line(ops, 10, y + 3, right, y + 3, [1.5, 1.2]);
  y += 5;

  for (const entry of input.lines) {
    const discount = entry.discountRate !== undefined && entry.discountRate.toString() !== '0';
    ops.push({ t: 'text', text: entry.name, x: 10, y, width: right - 10, size: 6.3 });
    y += 7.7;
    ops.push({
      t: 'text',
      text: `${money2(entry.unitPrice)}x ${qty(entry.qty)}`,
      x: 10,
      y,
      size: 6.2,
    });
    ops.push({
      t: 'text',
      text: `${money2(entry.total, refund)}${entry.taxLabel.trim()}`,
      x: 110,
      y,
      width: right - 110,
      align: 'right',
      size: 6.2,
    });
    y += 7.7;
    if (discount) {
      const percent = entry.discountRate!.toString().replace(/\.?0+$/, '');
      ops.push({ t: 'text', text: `discount -${percent}%`, x: 10, y, size: 6.2 });
      ops.push({
        t: 'text',
        text: money2(entry.total, refund),
        x: 110,
        y,
        width: right - 110,
        align: 'right',
        size: 6.2,
      });
      y += 7.7;
    }
  }
  line(ops, 10, y + 3, right, y + 3, [1.5, 1.2]);
  y += 6;

  ops.push({ t: 'text', text: 'TOTAL', x: 10, y, size: 6.2, bold: true });
  ops.push({
    t: 'text',
    text: money2(input.totals.totAmt, refund),
    x: 110,
    y,
    width: right - 110,
    align: 'right',
    size: 6.2,
    bold: true,
  });
  y += 9;
  for (const row of taxRows(input)) {
    ops.push({ t: 'text', text: row.label, x: 10, y, size: 6.2 });
    ops.push({
      t: 'text',
      text: row.amount,
      x: 110,
      y,
      width: right - 110,
      align: 'right',
      size: 6.2,
    });
    y += 9;
  }
  if (title) {
    for (const text of ['THIS IS NOT AN OFFICIAL', 'RECEIPT']) {
      ops.push({ t: 'text', text, x: 10, y, width: right - 10, align: 'center', size: LARGE, bold: true });
      y += 14;
    }
  }
  if (input.payments.length) {
    line(ops, 10, y + 2, right, y + 2, [1.5, 1.2]);
    y += 5;
    for (const payment of input.payments) {
      ops.push({ t: 'text', text: payment.label.toUpperCase(), x: 10, y, size: 6.2 });
      ops.push({
        t: 'text',
        text: money2(payment.amount, refund),
        x: 110,
        y,
        width: right - 110,
        align: 'right',
        size: 6.2,
      });
      y += 9;
    }
  }
  ops.push({ t: 'text', text: 'ITEMS NUMBER', x: 10, y, size: 6.2 });
  ops.push({
    t: 'text',
    text: String(input.lines.length),
    x: 110,
    y,
    width: right - 110,
    align: 'right',
    size: 6.2,
  });
  y += 10;

  line(ops, 10, y, right, y, [1.5, 1.2]);
  y += 4;
  ops.push({
    t: 'text',
    text: 'SDC INFORMATION',
    x: 10,
    y,
    width: right - 10,
    align: 'center',
    size: 5.6,
    bold: true,
  });
  y += 8.2;
  if (sdcAt) {
    ops.push({ t: 'text', text: `Date: ${sdcAt.date} Time: ${sdcAt.time}`, x: 10, y, size: 6.2 });
    y += 7.6;
    ops.push({ t: 'text', text: `SDC ID: ${sdc!.sdcId}`, x: 10, y, size: 6.2 });
    y += 7.6;
    ops.push({
      t: 'text',
      text: `RECEIPT NUMBER: ${sdc!.rcptNo}/${sdc!.totRcptNo} ${input.label}`,
      x: 10,
      y,
      size: 6.2,
    });
    y += 7.6;
    if (signed && sdc?.internalData) {
      ops.push({
        t: 'text',
        text: `Internal Data:${dash4(sdc.internalData)}`,
        x: 10,
        y,
        size: 6.2,
        width: right - 10,
      });
      y += 7.6;
    }
    if (signed && sdc?.signature) {
      ops.push({ t: 'text', text: `Receipt Signature:${dash4(sdc.signature)}`, x: 10, y, size: 6.2 });
      y += 7.6;
    }
  }
  if (qr) {
    ops.push({ t: 'image', data: qr, x: cx - 27, y: y + 2, w: 54, h: 54 });
    y += 60;
  }
  line(ops, 10, y + 2, right, y + 2, [1.5, 1.2]);
  y += 5;
  ops.push({ t: 'text', text: `RECEIPT NUMBER: ${input.cis.receiptNo}`, x: 10, y, size: 6.2 });
  y += 7.6;
  ops.push({ t: 'text', text: `DATE: ${cisAt.date} TIME: ${cisAt.time}`, x: 10, y, size: 6.2 });
  y += 7.6;
  ops.push({ t: 'text', text: `MRC: ${input.cis.mrc}`, x: 10, y, size: 6.2 });
  y += 7.6;
  line(ops, 10, y + 3, right, y + 3, [1.5, 1.2]);
  y += 6;
  ops.push({
    t: 'text',
    text: 'THANK YOU',
    x: 10,
    y,
    width: right - 10,
    align: 'center',
    size: 6.4,
    bold: true,
  });
  y += 8.2;
  ops.push({
    t: 'text',
    text: 'Thank you for your business.',
    x: 10,
    y,
    width: right - 10,
    align: 'center',
    size: 6.4,
  });
  y += 8.2;
  ops.push({
    t: 'text',
    text: `${input.cis.version} Powered by RRA VSDC EBM 2.1.`,
    x: 10,
    y,
    width: right - 10,
    align: 'center',
    size: 4.6,
  });
  y += 12;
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
      } else if (op.t === 'watermark') {
        // Light and diagonal, drawn first so the receipt stays readable over it.
        const size = Math.min(width / (op.text.length * 0.6 + 1), 96);
        doc.save();
        doc.rotate(-32, { origin: [width / 2, height / 2] });
        doc.font('Courier-Bold').fontSize(size).fillOpacity(0.12);
        doc.text(op.text, 0, height / 2 - size / 2, { width, align: 'center', lineBreak: false });
        doc.restore();
        doc.fillOpacity(1);
      } else if (op.t === 'text') {
        doc.font(op.bold ? 'Courier-Bold' : 'Courier').fontSize(op.size);
        if (op.width && op.align)
          doc.text(op.text, op.x, op.y, { width: op.width, align: op.align, lineBreak: false });
        else doc.text(op.text, op.x, op.y, { lineBreak: false });
      } else if (op.t === 'line') {
        doc.save();
        if (op.dash) doc.dash(op.dash[0], { space: op.dash[1] });
        doc.moveTo(op.x1, op.y1).lineTo(op.x2, op.y2).lineWidth(0.6).stroke();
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
