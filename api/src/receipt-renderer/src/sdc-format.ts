/**
 * SDC data on receipts (CMSR-59, RRA #31, CIS 7.24 / 7.25). Pure functions, no I/O.
 *
 *  - Counter:        "rcptNo/totRcptNo LABEL", e.g. "27/32 NS"
 *  - Internal data and receipt signature are printed with a dash after every 4th character
 *  - QR payload:     ddmmyyyy#hhmmss#<sdcId>#<sdcReceiptNo>#<internalData>#<receiptSignature>
 *
 * Assumptions to confirm on the RRA Test VSDC (written in the PR):
 *  - the date and time in the QR are the VSDC signing time (vsdcRcptPbctDate) in Africa/Kigali;
 *  - <sdcReceiptNo> is written exactly as printed in "RECEIPT NUMBER", i.e. formatCounter(), "27/32 NS";
 *  - internal data and signature go into the QR without dashes (the dashes are only for reading).
 */
import { toVsdcDateTime } from '@cmsr/shared';
import QRCode from 'qrcode';

export const RECEIPT_LABELS = ['NS', 'NR', 'CS', 'CR', 'TS', 'TR', 'PS'] as const;
export type ReceiptLabel = (typeof RECEIPT_LABELS)[number];

/** "27/32 NS": counter of the receipt type / total counter, then the label. */
export function formatCounter(rcptNo: number, totRcptNo: number, label: ReceiptLabel): string {
  for (const [name, value] of [['rcptNo', rcptNo], ['totRcptNo', totRcptNo]] as const) {
    if (!Number.isInteger(value) || value < 1) throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
  if (!(RECEIPT_LABELS as readonly string[]).includes(label)) throw new RangeError(`Unknown receipt label ${String(label)}`);
  return `${rcptNo}/${totRcptNo} ${label}`;
}

/** Inserts "-" after every 4th character ("GZGG-IZLY-TJSS-…"), never at the end. null / '' → ''. */
export function dash4(value: string | null | undefined): string {
  if (!value) return '';
  return value.match(/.{1,4}/g)!.join('-');
}

export type QrPayloadInput = {
  /** VSDC signing time (vsdcRcptPbctDate). */
  vsdcIssuedAt: Date;
  sdcId: string;
  rcptNo: number;
  totRcptNo: number;
  label: ReceiptLabel;
  internalData: string;
  receiptSignature: string;
};

/** ddmmyyyy#hhmmss#sdcId#sdcReceiptNo#internalData#receiptSignature (Africa/Kigali date and time). */
export function buildQrPayload(input: QrPayloadInput): string {
  const stamp = toVsdcDateTime(input.vsdcIssuedAt); // yyyyMMddHHmmss in Kigali
  const date = `${stamp.slice(6, 8)}${stamp.slice(4, 6)}${stamp.slice(0, 4)}`;
  const time = stamp.slice(8, 14);
  for (const [name, value] of [
    ['sdcId', input.sdcId],
    ['internalData', input.internalData],
    ['receiptSignature', input.receiptSignature],
  ] as const) {
    if (!value || value.includes('#')) throw new RangeError(`${name} is required and cannot contain "#"`);
  }
  return [date, time, input.sdcId, formatCounter(input.rcptNo, input.totRcptNo, input.label), input.internalData, input.receiptSignature].join('#');
}

/** PNG of the QR code (for PDF receipts). size = width in pixels; error correction M. */
export async function toQrImage(payload: string, options: { size?: number } = {}): Promise<Uint8Array> {
  const buffer = await QRCode.toBuffer(payload, { type: 'png', width: options.size ?? 256, margin: 2, errorCorrectionLevel: 'M' });
  return new Uint8Array(buffer);
}

/** PNG data URL of the QR code (browser previews and HTML receipts). */
export function toQrDataUrl(payload: string, options: { size?: number } = {}): Promise<string> {
  return QRCode.toDataURL(payload, { width: options.size ?? 256, margin: 2, errorCorrectionLevel: 'M' });
}

/**
 * ESC/POS commands that print `payload` as a QR code on a thermal printer (GS ( k, model 2), used by
 * the printing service (step 35). moduleSize 1–16 dots (default 6), error correction M.
 */
export function escPosQr(payload: string, options: { moduleSize?: number } = {}): Uint8Array {
  const moduleSize = options.moduleSize ?? 6;
  if (!Number.isInteger(moduleSize) || moduleSize < 1 || moduleSize > 16) throw new RangeError('moduleSize must be 1–16');
  const data = new TextEncoder().encode(payload);
  if (data.length > 7089) throw new RangeError('QR payload too long for ESC/POS');
  const store = data.length + 3;
  const GS = 0x1d;
  return Uint8Array.from([
    GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0x00, // fn 165: model 2
    GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, moduleSize, // fn 167: module size
    GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31, // fn 169: error correction M
    GS, 0x28, 0x6b, store & 0xff, store >> 8, 0x31, 0x50, 0x30, ...data, // fn 180: store data
    GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30, // fn 181: print
  ]);
}
