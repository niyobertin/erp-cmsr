import { fromVsdcDateTime } from '@cmsr/shared';
import jsQRModule from 'jsqr';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { RECEIPT_LABELS, buildQrPayload, dash4, escPosQr, formatCounter, toQrDataUrl, toQrImage } from './sdc-format.js';

// jsqr is CommonJS with an ESM-style d.ts: under NodeNext the default import is the module object.
type JsQr = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;
const jsQR = ((jsQRModule as unknown as { default?: JsQr }).default ?? jsQRModule) as unknown as JsQr;

/** saveSales sample response (spec / issue CMSR-50). */
const SAMPLE = {
  rcptNo: 27,
  totRcptNo: 32,
  intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
  rcptSign: 'TQZMKL57AGBMSTPO',
  vsdcRcptPbctDate: '20211027162114',
  sdcId: 'SDC010000005',
};
const samplePayload = () =>
  buildQrPayload({
    vsdcIssuedAt: fromVsdcDateTime(SAMPLE.vsdcRcptPbctDate)!,
    sdcId: SAMPLE.sdcId,
    rcptNo: SAMPLE.rcptNo,
    totRcptNo: SAMPLE.totRcptNo,
    label: 'NS',
    internalData: SAMPLE.intrlData,
    receiptSignature: SAMPLE.rcptSign,
  });

describe('buildQrPayload', () => {
  it('builds ddmmyyyy#hhmmss#sdcId#sdcReceiptNo#internalData#signature from the sample response', () => {
    expect(samplePayload()).toBe('27102021#162114#SDC010000005#27/32 NS#GZGGIZLYTJSSD7YLYLGIIG6FCY#TQZMKL57AGBMSTPO');
  });

  it('uses Kigali time (UTC+2) whatever the machine time zone', () => {
    const payload = buildQrPayload({
      vsdcIssuedAt: new Date('2026-12-31T22:30:05Z'),
      sdcId: 'SDC001000001',
      rcptNo: 1,
      totRcptNo: 1,
      label: 'NS',
      internalData: 'A',
      receiptSignature: 'B',
    });
    expect(payload.startsWith('01012027#003005#')).toBe(true);
  });

  it('refuses missing fields and "#" inside a field', () => {
    const base = { vsdcIssuedAt: new Date(), sdcId: 'S', rcptNo: 1, totRcptNo: 1, label: 'NS' as const, internalData: 'I', receiptSignature: 'R' };
    expect(() => buildQrPayload({ ...base, internalData: '' })).toThrow(/internalData/);
    expect(() => buildQrPayload({ ...base, sdcId: 'S#1' })).toThrow(/sdcId/);
  });
});

describe('dash4', () => {
  it('formats 26- and 16-character values without a trailing dash', () => {
    expect(dash4(SAMPLE.intrlData)).toBe('GZGG-IZLY-TJSS-D7YL-YLGI-IG6F-CY');
    expect(dash4(SAMPLE.rcptSign)).toBe('TQZM-KL57-AGBM-STPO');
    expect(dash4('ABCD')).toBe('ABCD');
  });

  it('returns an empty string for null, undefined and empty input', () => {
    expect(dash4(null)).toBe('');
    expect(dash4(undefined)).toBe('');
    expect(dash4('')).toBe('');
  });
});

describe('formatCounter', () => {
  it.each(RECEIPT_LABELS.map((label) => [label]))('formats %s', (label) => {
    expect(formatCounter(27, 32, label)).toBe(`27/32 ${label}`);
  });

  it('refuses non-positive counters and unknown labels', () => {
    expect(() => formatCounter(0, 1, 'NS')).toThrow(RangeError);
    expect(() => formatCounter(1, 1.5, 'NS')).toThrow(RangeError);
    expect(() => formatCounter(1, 1, 'XX' as 'NS')).toThrow(/Unknown receipt label/);
  });
});

describe('QR images', () => {
  it('generates a PNG that decodes back to the same payload', async () => {
    const payload = samplePayload();
    const png = PNG.sync.read(Buffer.from(await toQrImage(payload, { size: 300 })));
    const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
    expect(decoded?.data).toBe(payload);
  });

  it('gives a data URL for HTML previews', async () => {
    expect(await toQrDataUrl('x')).toMatch(/^data:image\/png;base64,/);
  });
});

describe('escPosQr (GS ( k)', () => {
  it('selects model 2, sets size and error correction, stores and prints the data', () => {
    const bytes = escPosQr('AB', { moduleSize: 4 });
    expect([...bytes.slice(0, 9)]).toEqual([0x1d, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0]);
    expect([...bytes.slice(9, 17)]).toEqual([0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x43, 4]);
    expect([...bytes.slice(25, 35)]).toEqual([0x1d, 0x28, 0x6b, 5, 0, 0x31, 0x50, 0x30, 0x41, 0x42]);
    expect([...bytes.slice(-8)]).toEqual([0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30]);
    expect(escPosQr('x')[16]).toBe(6);
    expect(() => escPosQr('x', { moduleSize: 0 })).toThrow(RangeError);
    expect(() => escPosQr('x'.repeat(8000))).toThrow(RangeError);
  });
});
