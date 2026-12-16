/**
 * A4 and 80 mm invoice templates (CMSR-61), taken from the layouts in `invoice-templete/`.
 *
 * The same invoice data renders either as an A4 sheet (company + RRA logos, parties, item table,
 * SDC block, QR and totals) or as an 80 mm narrow invoice. Every value comes from the invoice, the
 * company, the RRA codes and the VSDC signature; nothing about the company or the sale is hardcoded.
 * The 80 mm thermal receipt printed through ESC/POS remains the journaled text (see receipt.ts):
 * these templates are for PDF files and browser printing.
 */
import { round2, type DecimalLike } from '@cmsr/tax-engine';
import { PRINT_FORMATS, type PrintFormat } from '@cmsr/shared';
import { dash4, toQrDataUrl } from './sdc-format.js';
import type { ReceiptInput, ReceiptLine } from './receipt.js';

export const INVOICE_FORMATS = PRINT_FORMATS;
export type InvoiceFormat = PrintFormat;

export type InvoiceTemplateOptions = {
  format: InvoiceFormat;
  /** Company logo data URL used when the company has none of its own (the template logo). */
  defaultCompanyLogo?: string | null;
  /** RRA EBM badge, printed on every invoice, as a data URL. */
  rraLogo?: string | null;
  /** The QR code image; generated from the SDC payload when not given. */
  qrDataUrl?: string | null;
};

const NOT_OFFICIAL = 'THIS IS NOT AN OFFICIAL RECEIPT';
const TITLES: Partial<Record<string, string>> = {
  CS: 'COPY',
  CR: 'COPY',
  TS: 'TRAINING MODE',
  TR: 'TRAINING MODE',
  PS: 'PROFORMA',
};
const isRefund = (label: string) => label === 'NR' || label === 'CR' || label === 'TR';
const isSigned = (label: string) =>
  label === 'NS' || label === 'NR' || label === 'CS' || label === 'CR';

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 1,234.50 — always two decimals, negative on refunds (never "-0.00"). */
export function money2(value: DecimalLike, refund = false): string {
  const rounded = round2(value).abs();
  const signed = rounded.isZero() ? rounded : refund ? rounded.neg() : round2(value);
  const [whole, fraction] = signed.toFixed(2).split('.');
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${grouped}.${fraction}`;
}

const qty2 = (value: DecimalLike) => {
  const rounded = round2(value).abs();
  return rounded.lessThan(1) || !rounded.times(100).isInteger()
    ? rounded.toFixed(3)
    : rounded.toFixed(2);
};

/** 28/11/2026 and 21:15:34 in Africa/Kigali (UTC+2, no DST). */
function kigaliParts(date: Date): { date: string; time: string } {
  const local = new Date(date.getTime() + 2 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    date: `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${local.getUTCFullYear()}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`,
  };
}

const taxText = (code: string, rate: DecimalLike, rates: ReceiptInput['activeRates']) => {
  const found = rates.find((candidate) => candidate.code === code);
  const name = found?.name?.trim();
  if (name) return `${code}-${name}`;
  return `${code}-${round2(rate).toFixed(2)}%`;
};

const taxLabelOf = (line: ReceiptLine) => line.taxLabel.trim() || 'B';

const discountText = (line: ReceiptLine) => {
  if (line.discountRate === undefined || round2(line.discountRate).isZero()) return null;
  return `discount -${round2(line.discountRate)
    .toFixed(2)
    .replace(/\.?0+$/, '')}%`;
};

/** Tax bar lines of the invoice (TOTAL per tax type and the tax amounts), from the invoice totals. */
function taxLines(input: ReceiptInput) {
  const refund = isRefund(input.label);
  const used = new Set(input.lines.map((line) => taxLabelOf(line).charAt(0).toUpperCase()));
  const byCode = new Map(input.activeRates.map((rate) => [rate.code, rate]));
  const taxable: { label: string; amount: string }[] = [];
  const taxes: { label: string; amount: string }[] = [];
  for (const code of ['A', 'B', 'C', 'D'] as const) {
    const rate = byCode.get(code);
    if (!rate) continue;
    const positive = round2(rate.rate).greaterThan(0);
    if (!positive && !used.has(code)) continue;
    taxable.push({
      label: `TOTAL ${taxText(code, rate.rate, input.activeRates)}`,
      amount: money2(input.totals[`taxblAmt${code}`], refund),
    });
    if (positive)
      taxes.push({
        label: `TOTAL TAX ${code}`,
        amount: money2(input.totals[`taxAmt${code}`], refund),
      });
  }
  return { taxable, taxes };
}

function companyLines(input: ReceiptInput): string[] {
  const lines = [
    ...input.company.address.map((line) => line?.trim()).filter(Boolean),
    input.company.phone?.trim() ? `TEL: ${input.company.phone.trim()}` : null,
    input.company.email?.trim() ? `EMAIL: ${input.company.email.trim()}` : null,
    `TIN: ${input.company.tin}`,
  ];
  return lines.filter((line): line is string => Boolean(line));
}

/** QR data URL of the signed payload (null for labels without a QR). */
async function qrImage(
  input: ReceiptInput,
  options: InvoiceTemplateOptions,
): Promise<string | null> {
  if (options.qrDataUrl !== undefined) return options.qrDataUrl;
  if (!isSigned(input.label) || !input.sdc?.qr) return null;
  return toQrDataUrl(input.sdc.qr, { size: 360 });
}

/** The invoice as printable HTML: A4 sheet or 80 mm narrow receipt. */
export async function renderInvoiceHtml(
  input: ReceiptInput,
  options: InvoiceTemplateOptions,
): Promise<string> {
  const qr = await qrImage(input, options);
  const refund = isRefund(input.label);
  const title = TITLES[input.label];
  const signed = isSigned(input.label);
  const companyLogo = input.company.logoUrl?.trim() || options.defaultCompanyLogo || null;
  const sdc = input.sdc;
  const sdcAt = sdc ? kigaliParts(sdc.date) : null;
  const cisAt = kigaliParts(input.cis.date);
  const { taxable, taxes } = taxLines(input);
  const counter = sdc ? `${sdc.rcptNo}/${sdc.totRcptNo} ${input.label}` : '';
  const client = input.client ?? {};
  const rraLogo = options.rraLogo
    ? `<img class="rra" src="${escapeHtml(options.rraLogo)}" alt="RRA EBM">`
    : '';

  const style = `
    *{box-sizing:border-box}
    body{margin:0;background:#e5e7eb;color:#000;font-family:"Courier New",Courier,monospace}
    .sheet{position:relative;background:#fff;margin:0 auto;color:#000}
    .copy-watermark{position:absolute;top:50%;left:0;width:100%;transform:translateY(-50%) rotate(-32deg);text-align:center;font-weight:bold;letter-spacing:2mm;color:rgba(0,0,0,.12);pointer-events:none;z-index:2}
    .dash{border:0;border-top:1px dashed #000;margin:0}
    .center{text-align:center}
    .muted{color:#000}
    ${options.format === 'A4' ? A4_CSS : MM80_CSS}
  `;

  const body =
    options.format === 'A4'
      ? await a4Body(input, {
          qr,
          companyLogo,
          rraLogo,
          refund,
          title,
          signed,
          sdc,
          sdcAt,
          cisAt,
          taxable,
          taxes,
          counter,
          client,
        })
      : await mm80Body(input, {
          qr,
          companyLogo,
          rraLogo,
          refund,
          title,
          signed,
          sdc,
          sdcAt,
          cisAt,
          taxable,
          taxes,
          counter,
          client,
        });

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(`${input.label} ${input.cis.receiptNo}`)}</title><style>${style}</style></head><body>${body}</body></html>`;
}

type BodyParts = {
  qr: string | null;
  companyLogo: string | null;
  rraLogo: string;
  refund: boolean;
  title: string | undefined;
  signed: boolean;
  sdc: ReceiptInput['sdc'];
  sdcAt: { date: string; time: string } | null;
  cisAt: { date: string; time: string };
  taxable: { label: string; amount: string }[];
  taxes: { label: string; amount: string }[];
  counter: string;
  client: NonNullable<ReceiptInput['client']>;
};

const A4_CSS = `
  @page{size:A4;margin:0}
  .sheet{width:210mm;min-height:297mm;padding:6mm 8.8mm 5mm;display:flex;flex-direction:column;font-size:6.2pt}
  .copy-watermark{font-size:52pt}
  .top{display:grid;grid-template-columns:18mm 1fr 18mm;align-items:start;gap:2mm}
  .logo{width:22.5mm;height:22.5mm;object-fit:contain}
  .rra{width:21.8mm;height:21.8mm;object-fit:contain}
  .company{text-align:center;line-height:1.6}
  .company b{font-size:7.6pt}
  .parties{display:flex;justify-content:space-between;margin-top:4.5mm}
  .box{border:0.6pt solid #000;padding:2mm 2.5mm;line-height:1.6;min-height:10mm}
  .box.to{width:53mm}
  .box.no{width:43mm}
  .box .title{font-weight:bold;margin-bottom:1mm}
  table.items{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:2mm;border:0.65pt solid #000;height:166mm}
  table.items th,table.items td{border-right:0.65pt solid #000;border-bottom:0.65pt solid #000;padding:1mm 1.5mm;vertical-align:top;text-align:left;overflow:hidden}
  table.items th{border-bottom:0.65pt solid #000;font-weight:bold;font-size:6.2pt}
  table.items td.num{text-align:right}
  table.items tr.discount td{color:#000}
  .bottom{display:grid;grid-template-columns:1fr 26mm 82mm;gap:3mm;margin-top:2mm;align-items:start}
  .sdc{font-size:5.2pt;line-height:1.9}
  .sdc .title{font-weight:bold}
  .sdc .sub{font-size:5.2pt}
  .qr{text-align:center}
  .qr img{width:23mm;height:23mm}
  .totals{width:100%;border-collapse:collapse;border:0.6pt solid #000;font-size:5.5pt}
  .totals td{border:0.6pt solid #000;padding:1.3mm 2mm}
  .totals td:last-child{text-align:right;white-space:nowrap}
  .totals tr.items td{font-weight:bold}
  .footer{margin-top:auto;padding-top:2mm}
  .footer .thanks{font-weight:bold;text-align:center;font-size:6.4pt}
  .footer .thanks-line{text-align:center;font-size:5.8pt;margin-top:0.5mm}
  .footer .cis{font-size:5.1pt;margin-top:2.5mm}
  .center .title,.official{text-align:center;font-weight:bold;font-size:13pt;line-height:1.15}
  .official{margin-top:2mm}
`;

const MM80_CSS = `
  @page{size:80mm auto;margin:0}
  body{background:#fff}
  .sheet{width:80mm;padding:3mm;font-size:7pt;line-height:1.3}
  .copy-watermark{font-size:20pt;letter-spacing:1mm}
  .top{display:grid;grid-template-columns:10mm 1fr 10mm;align-items:start}
  .logo{width:9.9mm;height:9.9mm;object-fit:contain}
  .rra{width:9.9mm;height:9.9mm;object-fit:contain}
  .company{text-align:center}
  .company b{font-size:7.5pt}
  .title{text-align:center;font-weight:bold;font-size:14pt;margin:2mm 0 0}
  .subtitle{text-align:center;font-weight:bold;font-size:8pt;margin:0}
  .note{text-align:center;font-weight:bold;font-size:7pt;margin:1mm 0}
  .dash{margin:1.6mm 0}
  .client{text-align:center}
  .item{margin-top:1.2mm}
  .item .row{display:flex;justify-content:space-between;gap:2mm}
  .item .amount{white-space:nowrap}
  .item .discount{display:flex;justify-content:space-between}
  .total-row{display:flex;justify-content:space-between}
  .total-row.bold{font-weight:bold}
  .official{text-align:center;font-weight:bold;font-size:14pt;line-height:1.15;margin:2mm 0}
  .sdc-title{text-align:center;font-weight:bold;font-size:5.6pt}
  .sdc{font-size:7pt}
  .qr{text-align:center;margin:1.5mm 0}
  .qr img{width:19mm;height:19mm}
`;

async function a4Body(input: ReceiptInput, parts: BodyParts): Promise<string> {
  const refund = parts.refund;
  const address = companyLines(input)
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join('');
  const rows = input.lines
    .map((line, index) => {
      const discount = discountText(line);
      const amount = money2(line.total, refund);
      return `<tr>
        <td class="num">${index + 1}</td>
        <td>${escapeHtml(line.itemCd ?? '')}</td>
        <td>${escapeHtml(line.name)}${discount ? `<br>${escapeHtml(discount)}` : ''}</td>
        <td class="num">${qty2(line.qty)}</td>
        <td>${escapeHtml(taxLabelOf(line))}</td>
        <td class="num">${money2(line.unitPrice)}</td>
        <td class="num">${amount}</td>
      </tr>`;
    })
    .join('');
  const totalRows = [
    `<tr class="items"><td>Total</td><td>${money2(input.totals.totAmt, refund)}</td></tr>`,
    ...parts.taxable.map(
      (line) => `<tr><td>${escapeHtml(line.label)}</td><td>${line.amount}</td></tr>`,
    ),
    ...parts.taxes.map(
      (line) => `<tr><td>${escapeHtml(line.label)}</td><td>${line.amount}</td></tr>`,
    ),
    ...input.payments.map(
      (payment) =>
        `<tr><td>${escapeHtml(payment.label)}</td><td>${money2(payment.amount, refund)}</td></tr>`,
    ),
    `<tr><td>Items Number</td><td>${input.lines.length}</td></tr>`,
  ].join('');
  const titleBlock = [parts.title, refund ? 'REFUND' : null]
    .filter(Boolean)
    .map((text) => `<div class="title">${escapeHtml(String(text))}</div>`)
    .join('');
  return `<div class="sheet">
    ${parts.title ? `<div class="copy-watermark" data-watermark="${parts.title}" aria-hidden="true">${parts.title}</div>` : ''}
    <div class="top">
      ${parts.companyLogo ? `<img class="logo" src="${escapeHtml(parts.companyLogo)}" alt="Company logo">` : '<span></span>'}
      <div class="company"><b>${escapeHtml(input.company.tradeName)}</b>${address}</div>
      ${parts.rraLogo}
    </div>
    <hr class="dash" style="margin-top:4mm">
    <div class="center" style="margin-top:1.5mm">${titleBlock}</div>
    <div class="parties">
      <div class="box to">
        <div class="title">INVOICE TO</div>
        <div>TIN&nbsp;&nbsp;: ${escapeHtml(parts.client.tin ?? '')}</div>
        <div>Name&nbsp;: ${escapeHtml(parts.client.name ?? '')}</div>
        <div>Phone: ${escapeHtml(parts.client.mobile ?? '')}</div>
        ${input.wholesale?.purchaseCode ? `<div>Code&nbsp;&nbsp;: ${escapeHtml(input.wholesale.purchaseCode)}</div>` : ''}
      </div>
      <div class="box no">
        <div class="title">INVOICE NO : ${input.cis.receiptNo}</div>
        <div>Date : ${parts.cisAt.date}</div>
        ${input.wholesale?.dueDate ? `<div>Due date : ${escapeHtml(input.wholesale.dueDate)}</div>` : ''}
        ${input.wholesale?.dueDate && input.wholesale.paymentTermDays != null ? `<div>Terms : ${input.wholesale.paymentTermDays} day${input.wholesale.paymentTermDays === 1 ? '' : 's'}</div>` : ''}
      </div>
    </div>
    <table class="items">
      <thead><tr>
        <th style="width:4%">#</th><th style="width:18%">Item Code</th><th style="width:33%">Item Description</th>
        <th style="width:8%">Qty</th><th style="width:6%">Tax</th><th style="width:15%">Unit Price</th><th style="width:16%">Total Price</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="bottom">
      <div class="sdc">
        <div class="title">SDC INFORMATION</div>
        ${parts.sdcAt ? `<hr class="dash" style="margin:1mm 0"><div>Date: ${parts.sdcAt.date} Time: ${parts.sdcAt.time}</div>` : ''}
        ${parts.sdc ? `<div>SDC ID: ${escapeHtml(parts.sdc.sdcId)}</div><div>RECEIPT NUMBER: ${escapeHtml(parts.counter)}</div>` : ''}
        ${parts.signed && parts.sdc?.internalData ? `<div>Internal Data:${escapeHtml(dash4(parts.sdc.internalData))}</div>` : ''}
        ${parts.signed && parts.sdc?.signature ? `<div>Receipt Signature:${escapeHtml(dash4(parts.sdc.signature))}</div>` : ''}
        <hr class="dash" style="margin:1.2mm 0">
        <div>RECEIPT NUMBER: ${input.cis.receiptNo}</div>
        <div>DATE: ${parts.cisAt.date} TIME: ${parts.cisAt.time}</div>
        <div>MRC: ${escapeHtml(input.cis.mrc)}</div>
      </div>
      <div class="qr">${parts.qr ? `<img src="${escapeHtml(parts.qr)}" alt="QR">` : ''}</div>
      <div>
        <table class="totals"><tbody>${totalRows}</tbody></table>
        ${parts.title ? `<div class="official">${NOT_OFFICIAL}</div>` : ''}
      </div>
    </div>
    <hr class="dash" style="margin-top:3mm">
    <div class="footer">
      <div class="thanks">THANK YOU</div>
      <div class="thanks-line">Thank you for your business.</div>
      <div class="cis">${escapeHtml(input.cis.version)} Powered by RRA VSDC EBM 2.1.</div>
    </div>
  </div>`;
}

async function mm80Body(input: ReceiptInput, parts: BodyParts): Promise<string> {
  const refund = parts.refund;
  const address = companyLines(input)
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join('');
  const items = input.lines
    .map((line) => {
      const discount = discountText(line);
      return `<div class="item">
        <div>${escapeHtml(line.name)}</div>
        <div class="row"><span>${money2(line.unitPrice)}x ${qty2(line.qty)}</span><span class="amount">${money2(line.total, refund)}${escapeHtml(line.taxLabel.trim())}</span></div>
        ${discount ? `<div class="discount"><span>${escapeHtml(discount)}</span><span>${money2(line.total, refund)}</span></div>` : ''}
      </div>`;
    })
    .join('');
  const totals = [
    `<div class="total-row bold"><span>TOTAL</span><span>${money2(input.totals.totAmt, refund)}</span></div>`,
    ...parts.taxable.map(
      (line) =>
        `<div class="total-row"><span>${escapeHtml(line.label.toUpperCase())}</span><span>${line.amount}</span></div>`,
    ),
    ...parts.taxes.map(
      (line) =>
        `<div class="total-row"><span>${escapeHtml(line.label.toUpperCase())}</span><span>${line.amount}</span></div>`,
    ),
  ].join('');
  const payments = input.payments
    .map(
      (payment) =>
        `<div class="total-row"><span>${escapeHtml(payment.label.toUpperCase())}</span><span>${money2(payment.amount, refund)}</span></div>`,
    )
    .join('');
  const labels = [parts.title, refund ? 'REFUND' : null]
    .filter(Boolean)
    .map((text) => escapeHtml(String(text)));
  return `<div class="sheet">
    ${parts.title ? `<div class="copy-watermark" data-watermark="${parts.title}" aria-hidden="true">${parts.title}</div>` : ''}
    <div class="top">
      ${parts.companyLogo ? `<img class="logo" src="${escapeHtml(parts.companyLogo)}" alt="Company logo">` : '<span></span>'}
      <div class="company"><b>${escapeHtml(input.company.tradeName)}</b>${address}</div>
      ${parts.rraLogo}
    </div>
    ${labels[0] ? `<div class="title">${labels[0]}</div>` : ''}
    ${labels[1] ? `<div class="subtitle">${labels[1]}</div>` : ''}
    ${refund && input.refOriginalSdcReceiptNo ? `<div class="center">REF. NORMAL RECEIPT#: ${escapeHtml(input.refOriginalSdcReceiptNo)}</div>` : ''}
    ${refund ? '<div class="note">REFUND IS APPROVED ONLY FOR ORIGINAL SALES RECEIPT</div>' : ''}
    <hr class="dash">
    <div class="client">
      ${clientLine(parts.client.name, 'Client: ')}
      ${clientLine(parts.client.tin, 'Client TIN: ')}
      ${clientLine(parts.client.mobile, 'Client Tel: ')}
    </div>
    <hr class="dash">
    ${items}
    <hr class="dash">
    ${totals}
    ${parts.title ? `<hr class="dash"><div class="official">${NOT_OFFICIAL}</div>` : ''}
    ${input.payments.length ? '<hr class="dash">' + payments : ''}
    <div class="total-row"><span>ITEMS NUMBER</span><span>${input.lines.length}</span></div>
    <hr class="dash">
    <div class="sdc-title">SDC INFORMATION</div>
    ${parts.sdcAt ? `<div class="sdc">Date: ${parts.sdcAt.date} Time: ${parts.sdcAt.time}</div>` : ''}
    ${parts.sdc ? `<div class="sdc">SDC ID: ${escapeHtml(parts.sdc.sdcId)}</div><div class="sdc">RECEIPT NUMBER: ${escapeHtml(parts.counter)}</div>` : ''}
    ${parts.signed && parts.sdc?.internalData ? `<div class="sdc" style="word-break:break-all">Internal Data:${escapeHtml(dash4(parts.sdc.internalData))}</div>` : ''}
    ${parts.signed && parts.sdc?.signature ? `<div class="sdc">Receipt Signature:${escapeHtml(dash4(parts.sdc.signature))}</div>` : ''}
    ${parts.qr ? `<div class="qr"><img src="${escapeHtml(parts.qr)}" alt="QR"></div>` : ''}
    <hr class="dash">
    <div class="sdc">RECEIPT NUMBER: ${input.cis.receiptNo}</div>
    <div class="sdc">DATE: ${parts.cisAt.date} TIME: ${parts.cisAt.time}</div>
    <div class="sdc">MRC: ${escapeHtml(input.cis.mrc)}</div>
    <hr class="dash">
    <div class="center" style="font-weight:bold">THANK YOU</div>
    <div class="center">Thank you for your business.</div>
    <div class="center" style="font-size:4.6pt;margin-top:1mm">${escapeHtml(input.cis.version)} Powered by RRA VSDC EBM 2.1.</div>
  </div>`;
}

const clientLine = (value: string | null | undefined, label: string) =>
  value ? `<div>${escapeHtml(label)}${escapeHtml(value)}</div>` : '';
