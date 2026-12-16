/**
 * Receipt renderer (CMSR-58, RRA #17, #18, #32–#36, #46, #48, #49, #52, #55, #56, Test T18).
 *
 * One structured layout (renderLayout) is built from the invoice and its VSDC signature; renderText
 * prints that layout for 58 mm (40 chars) or 80 mm (48 chars) rolls. The same text is printed and
 * stored in the electronic journal, so it must never change for the same input.
 *
 * Block order (CIS spec §11–17 examples, pages 6–10):
 *   RRA logo → header (trade name, address, TIN) → [COPY / TRAINING MODE / PROFORMA] → [REFUND +
 *   REF. NORMAL RECEIPT#] → top message → client → items (+ discount line) → totals per tax label →
 *   [THIS IS NOT AN OFFICIAL RECEIPT] → payments → ITEMS NUMBER → [title again] → SDC INFORMATION
 *   (date, time, SDC ID, RECEIPT NUMBER A/B RT, internal data, signature, QR) → CIS block (receipt
 *   number, date, time, MRC, version) → bottom message.
 *
 * Rules: tax labels with a rate > 0 always print; 0 % labels (A, C, D) only when a line uses them.
 * NR / CR print every amount negative (quantities and unit prices stay positive, as in the spec).
 * TS / TR / PS print no internal data, signature or QR; PS prints no payments or item count (spec
 * example). Missing mandatory data throws RendererError: a non-compliant receipt is never rendered.
 */
import { round2, type DecimalLike, type TaxTotals } from '@cmsr/tax-engine';
import { quantity } from '@cmsr/shared';
import { dash4, formatCounter, type ReceiptLabel } from './sdc-format.js';

export type ReceiptLine = {
  name: string;
  /** RRA item code (itemCd), printed in the A4 invoice's Item Code column. */
  itemCd?: string;
  unitPrice: DecimalLike;
  qty: DecimalLike;
  /** Line total after discount (VAT-inclusive), positive. */
  total: DecimalLike;
  /** Tax designation printed after the amount, e.g. "A-EX" or "B". Its first letter is the tax type. */
  taxLabel: string;
  discountRate?: DecimalLike;
  /** Amount before discount (supply amount); printed on the item line when there is a discount. */
  supplyAmt?: DecimalLike;
};

export type ReceiptInput = {
  label: ReceiptLabel;
  company: {
    tradeName: string;
    legalName: string;
    address: [string, string, string] | string[];
    tin: string;
    phone?: string | null;
    email?: string | null;
    logoUrl?: string | null;
  };
  branch: { topMessage?: string | null; bottomMessage?: string | null };
  client?: { tin?: string | null; name?: string | null; mobile?: string | null };
  /**
   * CMSR-55: extra fields of the A4/A5 wholesale invoice. The 80 mm receipt ignores them (the purchase
   * code already goes to the VSDC; due date and terms only matter on a credit invoice).
   */
  wholesale?: {
    purchaseCode?: string | null;
    /** yyyy-MM-dd; only on a credit invoice. */
    dueDate?: string | null;
    paymentTermDays?: number | null;
  };
  /** SDC receipt number of the original sale (NR / CR), e.g. "168/258 NS". */
  refOriginalSdcReceiptNo?: string | null;
  lines: ReceiptLine[];
  /** From @cmsr/tax-engine, positive amounts (refund signs are applied here). */
  totals: TaxTotals;
  /** RRA tax types (class 04): code A–D, short name (e.g. "EX") and rate in percent. */
  activeRates: { code: string; name: string; rate: DecimalLike }[];
  payments: { label: string; amount: DecimalLike }[];
  sdc?: {
    date: Date;
    sdcId: string;
    rcptNo: number;
    totRcptNo: number;
    internalData?: string | null;
    signature?: string | null;
    qr?: string | null;
  };
  cis: { receiptNo: number; date: Date; mrc: string; version: string };
  width: 40 | 48;
};

export type ReceiptBlock =
  | { type: 'logo' }
  | { type: 'center'; text: string; emphasis?: 'double' | 'bold' }
  | { type: 'text'; text: string }
  | { type: 'separator' }
  | { type: 'pair'; left: string; right: string; emphasis?: 'bold' }
  | { type: 'item'; name: string; unitPrice: string; qty: string; amount: string; taxLabel: string }
  | { type: 'discount'; rate: string; amount: string }
  | { type: 'qr'; payload: string };

export class RendererError extends Error {
  public constructor(public readonly missing: string[]) {
    super(`Receipt cannot be rendered, missing or invalid: ${missing.join(', ')}`);
    this.name = 'RendererError';
  }
}

const NOT_OFFICIAL = 'THIS IS NOT AN OFFICIAL RECEIPT';
const TITLES: Partial<Record<ReceiptLabel, string>> = {
  CS: 'COPY',
  CR: 'COPY',
  TS: 'TRAINING MODE',
  TR: 'TRAINING MODE',
  PS: 'PROFORMA',
};
const isRefund = (label: ReceiptLabel) => label === 'NR' || label === 'CR' || label === 'TR';
const isSigned = (label: ReceiptLabel) =>
  label === 'NS' || label === 'NR' || label === 'CS' || label === 'CR';

const amount2 = (value: DecimalLike) => round2(value).toFixed(2);

/** Amount as printed: 2 decimals, negative on refunds (never "-0.00"). */
function money(value: DecimalLike, refund: boolean): string {
  const rounded = round2(value).abs();
  if (rounded.isZero()) return '0.00';
  return (refund ? rounded.neg() : round2(value)).toFixed(2);
}

/** Quantity: 2 decimals, or 3 when the value has a third decimal or is below 1 (0.200, 5.354). */
function formatQty(value: DecimalLike): string {
  const qty = quantity(String(value));
  return qty.abs().lessThan(1) || !qty.times(100).isInteger() ? qty.toFixed(3) : qty.toFixed(2);
}

/** "25", "12.5": a percentage without trailing zeros. */
function percent(value: DecimalLike): string {
  return round2(value)
    .abs()
    .toFixed(2)
    .replace(/\.?0+$/, '');
}

function rateText(rate: DecimalLike): string {
  return round2(rate).toFixed(2);
}

/** "25/5/2012" and "11:07:35" in Africa/Kigali (UTC+2, no DST). */
function kigaliDateTime(date: Date): { date: string; time: string } {
  const local = new Date(date.getTime() + 2 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${local.getUTCDate()}/${local.getUTCMonth() + 1}/${local.getUTCFullYear()}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`,
  };
}

function validate(input: ReceiptInput): void {
  const missing: string[] = [];
  const blank = (value: unknown) => typeof value !== 'string' || value.trim() === '';
  if (input.width !== 40 && input.width !== 48) missing.push('width (40 or 48)');
  if (blank(input.company?.tradeName)) missing.push('company.tradeName');
  if (!/^\d{9}$/.test(input.company?.tin ?? '')) missing.push('company.tin');
  if (!(input.company?.address ?? []).some((line) => !blank(line))) missing.push('company.address');
  if (!input.lines?.length) missing.push('lines');
  input.lines?.forEach((line, index) => {
    if (blank(line.name)) missing.push(`lines[${index}].name`);
    if (blank(line.taxLabel)) missing.push(`lines[${index}].taxLabel`);
  });
  if (!input.totals) missing.push('totals');
  if (!input.activeRates?.length) missing.push('activeRates');
  if (input.label !== 'PS' && !input.payments?.length) missing.push('payments');
  if (isRefund(input.label) && input.label !== 'TR' && blank(input.refOriginalSdcReceiptNo))
    missing.push('refOriginalSdcReceiptNo');
  const sdc = input.sdc;
  if (!sdc) missing.push('sdc');
  else {
    if (!(sdc.date instanceof Date) || Number.isNaN(sdc.date.getTime())) missing.push('sdc.date');
    if (blank(sdc.sdcId)) missing.push('sdc.sdcId');
    if (!Number.isInteger(sdc.rcptNo) || sdc.rcptNo < 1) missing.push('sdc.rcptNo');
    if (!Number.isInteger(sdc.totRcptNo) || sdc.totRcptNo < 1) missing.push('sdc.totRcptNo');
    if (isSigned(input.label)) {
      if (blank(sdc.internalData)) missing.push('sdc.internalData');
      if (blank(sdc.signature)) missing.push('sdc.signature');
      if (blank(sdc.qr)) missing.push('sdc.qr');
    }
  }
  const cis = input.cis;
  if (!cis) missing.push('cis');
  else {
    if (!Number.isInteger(cis.receiptNo) || cis.receiptNo < 1) missing.push('cis.receiptNo');
    if (!(cis.date instanceof Date) || Number.isNaN(cis.date.getTime())) missing.push('cis.date');
    if (blank(cis.mrc)) missing.push('cis.mrc');
    if (blank(cis.version)) missing.push('cis.version');
  }
  if (missing.length > 0) throw new RendererError(missing);
}

/** Structured receipt, in print order (A4/A5 PDF draws it; renderText prints it on a roll). */
export function renderLayout(input: ReceiptInput): ReceiptBlock[] {
  validate(input);
  const { label } = input;
  const refund = isRefund(label);
  const title = TITLES[label];
  const blocks: ReceiptBlock[] = [{ type: 'logo' }];
  const center = (text: string, emphasis?: 'double' | 'bold') =>
    blocks.push({ type: 'center', text, ...(emphasis ? { emphasis } : {}) });
  // Never two separators in a row (e.g. no top message and no buyer between header and items).
  const separator = () => {
    if (blocks[blocks.length - 1]?.type !== 'separator') blocks.push({ type: 'separator' });
  };

  center(input.company.tradeName.trim(), 'bold');
  for (const line of input.company.address) if (line?.trim()) center(line.trim());
  center(`TIN: ${input.company.tin}`);
  if (title) center(title, 'double');
  separator();

  if (refund) {
    center('REFUND', 'double');
    if (label !== 'TR') {
      center('REF. NORMAL RECEIPT#:');
      center(input.refOriginalSdcReceiptNo!.trim());
    }
    separator();
    center('REFUND IS APPROVED ONLY FOR');
    center('ORIGINAL SALES RECEIPT');
  }
  for (const line of (input.branch.topMessage ?? '').split('\n'))
    if (line.trim()) center(line.trim());
  const client = input.client ?? {};
  if (client.tin) blocks.push({ type: 'text', text: `Client ID: ${client.tin}` });
  if (client.name?.trim()) blocks.push({ type: 'text', text: `Client: ${client.name.trim()}` });
  if (client.mobile?.trim()) blocks.push({ type: 'text', text: `Mobile: ${client.mobile.trim()}` });
  separator();

  for (const line of input.lines) {
    const discounted = line.discountRate !== undefined && !round2(line.discountRate).isZero();
    const lineAmount = discounted && line.supplyAmt !== undefined ? line.supplyAmt : line.total;
    blocks.push({
      type: 'item',
      name: line.name.trim(),
      unitPrice: amount2(line.unitPrice),
      qty: formatQty(line.qty),
      amount: money(lineAmount, refund),
      taxLabel: line.taxLabel.trim(),
    });
    if (discounted)
      blocks.push({
        type: 'discount',
        rate: `-${percent(line.discountRate!)}%`,
        amount: money(line.total, refund),
      });
  }
  separator();

  const totals = input.totals;
  blocks.push({
    type: 'pair',
    left: 'TOTAL',
    right: money(totals.totAmt, refund),
    emphasis: 'bold',
  });
  const used = new Set(input.lines.map((line) => line.taxLabel.trim().charAt(0).toUpperCase()));
  const byCode = new Map(input.activeRates.map((rate) => [rate.code, rate]));
  const taxLines: ReceiptBlock[] = [];
  for (const code of ['A', 'B', 'C', 'D'] as const) {
    const rate = byCode.get(code);
    if (!rate) continue;
    const positive = round2(rate.rate).greaterThan(0);
    if (!positive && !used.has(code)) continue;
    const name = positive
      ? `${code}-${rateText(rate.rate)}%`
      : rate.name?.trim()
        ? `${code}-${rate.name.trim()}`
        : code;
    blocks.push({
      type: 'pair',
      left: `TOTAL ${name}`,
      right: money(totals[`taxblAmt${code}`], refund),
    });
    if (positive)
      taxLines.push({
        type: 'pair',
        left: `TOTAL TAX ${code}`,
        right: money(totals[`taxAmt${code}`], refund),
      });
  }
  blocks.push(...taxLines);
  blocks.push({ type: 'pair', left: 'TOTAL TAX', right: money(totals.totTaxAmt, refund) });
  separator();
  // RRA #55, CIS §11: the warning comes after the tax calculation.
  if (title) {
    center(NOT_OFFICIAL, 'double');
    separator();
  }

  if (label !== 'PS') {
    for (const payment of input.payments)
      blocks.push({
        type: 'pair',
        left: payment.label.trim().toUpperCase(),
        right: money(payment.amount, refund),
      });
    blocks.push({ type: 'pair', left: 'ITEMS NUMBER', right: String(input.lines.length) });
    separator();
  }
  if (title) {
    center(title, 'double');
    separator();
  }

  const sdc = input.sdc!;
  const sdcAt = kigaliDateTime(sdc.date);
  center('SDC INFORMATION', 'bold');
  blocks.push({ type: 'pair', left: `Date: ${sdcAt.date}`, right: `Time: ${sdcAt.time}` });
  blocks.push({ type: 'pair', left: 'SDC ID:', right: sdc.sdcId });
  blocks.push({
    type: 'pair',
    left: 'RECEIPT NUMBER:',
    right: formatCounter(sdc.rcptNo, sdc.totRcptNo, label),
  });
  if (isSigned(label)) {
    blocks.push({ type: 'text', text: 'Internal Data:' });
    center(dash4(sdc.internalData));
    blocks.push({ type: 'text', text: 'Receipt Signature:' });
    center(dash4(sdc.signature));
    blocks.push({ type: 'qr', payload: sdc.qr! });
  }
  separator();

  const cisAt = kigaliDateTime(input.cis.date);
  blocks.push({ type: 'pair', left: 'RECEIPT NUMBER:', right: String(input.cis.receiptNo) });
  blocks.push({ type: 'pair', left: `DATE: ${cisAt.date}`, right: `TIME: ${cisAt.time}` });
  blocks.push({ type: 'pair', left: 'MRC:', right: input.cis.mrc.trim() });
  blocks.push({ type: 'pair', left: 'CIS VERSION:', right: input.cis.version.trim() });
  separator();
  for (const line of (input.branch.bottomMessage ?? '').split('\n'))
    if (line.trim()) center(line.trim());
  return blocks;
}

/** Splits text into lines of at most `width` characters, at spaces when possible. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (word.length > width) {
      if (current) out.push(current);
      current = '';
      for (let i = 0; i < word.length; i += width) {
        const chunk = word.slice(i, i + width);
        if (chunk.length === width) out.push(chunk);
        else current = chunk;
      }
    } else if (!current) current = word;
    else if (current.length + 1 + word.length <= width) current = `${current} ${word}`;
    else {
      out.push(current);
      current = word;
    }
  }
  if (current || out.length === 0) out.push(current);
  return out;
}

export function centerLine(text: string, width: number): string {
  const pad = Math.max(0, Math.floor((width - text.length) / 2));
  return `${' '.repeat(pad)}${text}`.trimEnd();
}

/** Left text and right text on one line; when they do not fit, the right part goes on its own line. */
export function pairLines(left: string, right: string, width: number): string[] {
  if (left.length + 1 + right.length <= width)
    return [`${left}${' '.repeat(width - left.length - right.length)}${right}`];
  return [...wrap(left, width), right.padStart(width)];
}

/**
 * The receipt as plain text for a 40- (58 mm) or 48-character (80 mm) roll, lines joined with "\n".
 * The QR code prints as the placeholder line "[QR]" (the printer draws the code there, step 35).
 */
export function renderText(input: ReceiptInput): string {
  const width = input.width;
  const lines: string[] = [];
  for (const block of renderLayout(input)) {
    switch (block.type) {
      case 'logo':
        lines.push(centerLine('[RRA LOGO]', width));
        break;
      case 'center':
        for (const part of wrap(block.text, width)) lines.push(centerLine(part, width));
        break;
      case 'text':
        lines.push(...wrap(block.text, width));
        break;
      case 'separator':
        lines.push('-'.repeat(width));
        break;
      case 'pair':
        lines.push(...pairLines(block.left, block.right, width));
        break;
      case 'item': {
        lines.push(...wrap(block.name, width));
        const left = `${block.unitPrice}x`;
        const right = `${block.amount}${block.taxLabel}`;
        const middleWidth = width - left.length - right.length;
        if (middleWidth >= block.qty.length + 2) {
          const qty = block.qty.padStart(Math.floor((middleWidth + block.qty.length) / 2));
          lines.push(`${left}${qty}${' '.repeat(middleWidth - qty.length)}${right}`);
        } else {
          lines.push(`${left} ${block.qty}`, right.padStart(width));
        }
        break;
      }
      case 'discount':
        lines.push(...pairLines(`discount ${block.rate}`, block.amount, width));
        break;
      case 'qr':
        lines.push(centerLine('[QR]', width));
        break;
    }
  }
  return lines.join('\n');
}
