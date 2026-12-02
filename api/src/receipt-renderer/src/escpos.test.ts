import { describe, expect, it } from 'vitest';
import { encodeCp437, toEscPos } from './escpos.js';
import { escPosQr } from './sdc-format.js';

const ESC = 0x1b;
const GS = 0x1d;
const asText = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('encodeCp437', () => {
  it('passes ASCII through and maps the accents a receipt can print', () => {
    expect([...encodeCp437('AZ 09')]).toEqual([65, 90, 32, 48, 57]);
    expect([...encodeCp437('éàü')]).toEqual([0x82, 0x85, 0x81]);
    expect([...encodeCp437('a—b')]).toEqual([97, 0x3f, 98]);
  });

  it('prints unknown characters as ? and tabs as a space', () => {
    expect([...encodeCp437('€\t•')]).toEqual([0x3f, 0x20, 0x3f]);
  });
});

describe('toEscPos', () => {
  it('initialises, selects font A for 48 columns and prints the lines in order', () => {
    const bytes = toEscPos('AB\nCD', { width: 48, cut: false, feedLines: 0 });
    expect([...bytes.slice(0, 8)]).toEqual([ESC, 0x40, ESC, 0x61, 0x00, ESC, 0x21, 0x00]);
    expect(asText(bytes.slice(8))).toBe('AB\nCD\n');
  });

  it('selects font B (condensed) for a 40-column 58 mm receipt', () => {
    const bytes = toEscPos('AB', { width: 40, cut: false, feedLines: 0 });
    expect(bytes[7]).toBe(0x01);
  });

  it('feeds and cuts at the end', () => {
    const bytes = toEscPos('A', { width: 48 });
    expect([...bytes.slice(-7)]).toEqual([27, 100, 3, GS, 0x56, 0x42, 0x00]);
  });

  it('draws the QR code where the text has its placeholder, centred, and skips the logo placeholder', () => {
    const payload = '01012026#120000#SDC001000001#12/259 NS#INT#SIG';
    const bytes = toEscPos('[RRA LOGO]\nSHOP\n[QR]\nBYE', { width: 48, qr: payload, cut: false, feedLines: 0 });
    const asLine = (line: string) => [...encodeCp437(line), 0x0a];
    const hasLine = (needle: number[]) => bytes.some((_, index) => needle.every((byte, offset) => bytes[index + offset] === byte));
    expect(hasLine(asLine('[RRA LOGO]'))).toBe(false);
    expect(hasLine(asLine('[QR]'))).toBe(false);
    expect(hasLine(asLine(payload))).toBe(false);
    expect(hasLine(asLine('SHOP'))).toBe(true);
    const qr = escPosQr(payload);
    const at = bytes.findIndex((_, index) => qr.every((byte, offset) => bytes[index + offset] === byte));
    expect(at).toBeGreaterThan(0);
    expect([...bytes.slice(at - 3, at)]).toEqual([ESC, 0x61, 0x01]);
    expect([...bytes.slice(at + qr.length, at + qr.length + 4)]).toEqual([ESC, 0x61, 0x00, 0x0a]);
  });

  it('refuses a line wider than the roll instead of printing a clipped fiscal receipt', () => {
    expect(() => toEscPos('x'.repeat(41), { width: 40 })).toThrow(/wider than 40 columns/);
  });

  it('refuses a QR placeholder without a payload', () => {
    expect(() => toEscPos('A\n[QR]', { width: 48 })).toThrow(/no payload/);
  });

  it('validates its options', () => {
    expect(() => toEscPos('', {})).toThrow(RangeError);
    expect(() => toEscPos('A', { width: 42 as 40 })).toThrow(/width/);
    expect(() => toEscPos('A', { feedLines: 11 })).toThrow(/feedLines/);
  });
});
