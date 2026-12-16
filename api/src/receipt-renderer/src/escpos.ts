/**
 * ESC/POS output (CMSR-61, RRA #17, #18, #46, #49, #52).
 *
 * The thermal receipt is the journaled text, unchanged, so the electronic journal and the paper agree.
 * This module only wraps that text in printer commands:
 *   init → font → each line (LF) → RRA logo and QR code where the text has its "[RRA LOGO]" / "[QR]"
 *   placeholders → feed → cut.
 *
 * Font: a 40-column (58 mm) receipt prints in font B (9 × 17 dots, 42 columns on a 384-dot head); a
 * 48-column (80 mm) receipt prints in font A (12 × 24 dots, 48 columns on a 576-dot head). The service
 * checks the receipt fits the printer before sending (see @cmsr/shared printerColumns).
 *
 * The RRA logo is sent with every receipt as a raster image (RRA #32): nothing depends on the printer
 * holding a stored logo. COPY / TRAINING MODE / PROFORMA / REFUND and the "not official" warning print
 * double width and height (RRA #55, CIS §11: at least twice the size of the amounts).
 * A line wider than the roll throws instead of printing a truncated (non-compliant) receipt.
 */
import { wrap } from './receipt.js';
import { escPosQr } from './sdc-format.js';

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** 1 bit per dot, rows top to bottom, most significant bit left, 1 = black. */
export type EscPosRaster = { widthDots: number; heightDots: number; data: Uint8Array };

/** The centred lines of the receipt text that print enlarged. */
const LARGE_LINES = new Set(['COPY', 'TRAINING MODE', 'PROFORMA', 'REFUND', 'THIS IS NOT AN OFFICIAL RECEIPT']);

/** GS v 0: print a raster image, centred. */
function escPosRaster(image: EscPosRaster): number[] {
  const bytesPerRow = Math.ceil(image.widthDots / 8);
  if (image.data.length !== bytesPerRow * image.heightDots) throw new RangeError('Logo data does not match its size');
  return [
    ESC, 0x61, 0x01,
    GS, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, image.heightDots & 0xff, image.heightDots >> 8,
    ...image.data,
    ESC, 0x61, 0x00,
  ];
}

export type EscPosOptions = {
  /** Receipt columns: 40 (58 mm, font B) or 48 (80 mm, font A). */
  width?: 40 | 48;
  /** The RRA logo as a 1-bit raster; required when the text has a "[RRA LOGO]" line. */
  logo?: EscPosRaster | null;
  /** QR payload; required when the text has a "[QR]" line. */
  qr?: string | null;
  /** Feed and cut the paper at the end (default true). */
  cut?: boolean;
  /** Blank lines before the cut (default 3). */
  feedLines?: number;
};

/** Printable characters of code page 437 above ASCII (the accents a Rwandan receipt can contain). */
const CP437_HIGH: Record<string, number> = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ä': 0x84, 'à': 0x85, 'å': 0x86, 'ç': 0x87, 'ê': 0x88, 'ë': 0x89, 'è': 0x8a, 'ï': 0x8b,
  'î': 0x8c, 'ì': 0x8d, 'Ä': 0x8e, 'Å': 0x8f, 'É': 0x90, 'æ': 0x91, 'Æ': 0x92, 'ô': 0x93, 'ö': 0x94, 'ò': 0x95, 'û': 0x96, 'ù': 0x97,
  'ÿ': 0x98, 'Ö': 0x99, 'Ü': 0x9a, '¢': 0x9b, '£': 0x9c, '¥': 0x9d, 'ƒ': 0x9f, 'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4,
  'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7, '¿': 0xa8, '¬': 0xaa, '½': 0xab, '¼': 0xac, '¡': 0xad, '«': 0xae, '»': 0xaf, '°': 0xf8, '±': 0xf1,
  '÷': 0xf6, '≈': 0xf7, '²': 0xfd,
};

/**
 * Text as code page 437 bytes (the printer's default). ASCII passes through; supported accents map to
 * their CP437 code; anything else prints as "?" so the printer never receives an unknown byte.
 */
export function encodeCp437(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (code >= 0x20 && code <= 0x7e) out.push(code);
    else if (char === '\t') out.push(0x20);
    else out.push(CP437_HIGH[char] ?? 0x3f);
  }
  return Uint8Array.from(out);
}

/**
 * The journaled receipt text as ESC/POS bytes. `[QR]` becomes the QR code and `[RRA LOGO]` the RRA logo
 * (both centered). Lines wider than `width` throw: a clipped fiscal receipt is worse than no receipt.
 */
export function toEscPos(text: string, options: EscPosOptions = {}): Uint8Array {
  const width = options.width ?? 48;
  if (width !== 40 && width !== 48) throw new RangeError('width must be 40 (58 mm) or 48 (80 mm)');
  if (typeof text !== 'string' || text.trim() === '') throw new RangeError('Receipt text is required');
  const feedLines = options.feedLines ?? 3;
  if (!Number.isInteger(feedLines) || feedLines < 0 || feedLines > 10) throw new RangeError('feedLines must be 0–10');
  const cut = options.cut ?? true;
  const lines = text.replace(/\r/g, '').split('\n');
  const out: number[] = [ESC, 0x40, ESC, 0x61, 0x00, ESC, 0x21, width === 40 ? 0x01 : 0x00];

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '[RRA LOGO]') {
      if (!options.logo) throw new RangeError(`Line ${index + 1} is the RRA logo but no logo image was given`);
      out.push(...escPosRaster(options.logo));
      return;
    }
    if (trimmed === '[QR]') {
      if (!options.qr) throw new RangeError(`Line ${index + 1} is the QR code but no payload was given`);
      out.push(ESC, 0x61, 0x01, ...escPosQr(options.qr), ESC, 0x61, 0x00, LF);
      return;
    }
    if (line.length > width) throw new RangeError(`Line ${index + 1} is wider than ${width} columns`);
    // Centred titles only (they are indented): an item that happens to be called "Copy" stays normal.
    if (line.startsWith(' ') && LARGE_LINES.has(trimmed)) {
      out.push(ESC, 0x61, 0x01, GS, 0x21, 0x11);
      for (const part of wrap(trimmed, Math.floor(width / 2))) out.push(...encodeCp437(part), LF);
      out.push(GS, 0x21, 0x00, ESC, 0x61, 0x00);
      return;
    }
    out.push(...encodeCp437(line), LF);
  });

  if (feedLines > 0) out.push(ESC, 0x64, feedLines);
  if (cut) out.push(GS, 0x56, 0x42, 0x00); // partial cut after feeding
  return Uint8Array.from(out);
}
