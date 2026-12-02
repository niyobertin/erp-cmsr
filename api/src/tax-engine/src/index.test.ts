import { Decimal as DecimalJs } from 'decimal.js';
import { describe, expect, it } from 'vitest';
import {
  TaxEngineError,
  calculate,
  computeLine,
  computeTotals,
  round2,
  taxFromInclusive,
  toVsdcNumber,
  toVsdcNumbers,
  toVsdcTotals,
  type TaxLineInput,
} from './index.js';

/** Rates as RRA class 04 sends them (A-EX 0, B 18, C 0, D 0). */
const RATES = { A: '0', B: '18', C: '0', D: '0' };
const s = (value: { toFixed(dp: number): string }) => value.toFixed(2);

describe('golden tests (issue CMSR-57)', () => {
  it.each([
    ['5340.00', '18', '814.58'],
    ['300.00', '18', '45.76'],
    ['880000.00', '18', '134237.29'],
    ['-36139.50', '18', '-5512.81'],
    ['1000.00', '0', '0.00'],
  ])('tax on %s at %s %% is %s', (amount, rate, expected) => {
    expect(s(taxFromInclusive(amount, rate))).toBe(expected);
  });

  it('33,600 × 0.200 with −25 % is 5,040.00, part of the 5,340 B total', () => {
    const line = computeLine({ qty: '0.200', unitPrice: '33600', discountRate: '25', taxTyCd: 'B' }, RATES);
    expect([line.supplyAmt, line.discountAmt, line.taxableAmt, line.totalAmt].map(s)).toEqual(['6720.00', '1680.00', '5040.00', '5040.00']);
    expect(s(line.taxAmt)).toBe('768.81');
    const other = computeLine({ qty: 1, unitPrice: 300, taxTyCd: 'B' }, RATES);
    const totals = computeTotals([line, other], RATES);
    expect(s(totals.taxblAmtB)).toBe('5340.00');
    // Label tax on the label total (814.58), not Σ rounded line taxes (768.81 + 45.76 = 814.57).
    expect(s(totals.taxAmtB)).toBe('814.58');
    expect(s(totals.totTaxAmt)).toBe('814.58');
  });
});

describe('computeTotals', () => {
  it('splits a mixed A + B + D basket per label', () => {
    const { lines, totals } = calculate(
      [
        { qty: 2, unitPrice: '500', taxTyCd: 'A' },
        { qty: '1.5', unitPrice: '2000', taxTyCd: 'B' },
        { qty: 1, unitPrice: '1180', taxTyCd: 'B', discountRate: '10' },
        { qty: 3, unitPrice: '250', taxTyCd: 'D' },
      ],
      RATES,
    );
    expect(lines.map((line) => s(line.taxableAmt))).toEqual(['1000.00', '3000.00', '1062.00', '750.00']);
    expect({
      taxblAmtA: s(totals.taxblAmtA),
      taxblAmtB: s(totals.taxblAmtB),
      taxblAmtC: s(totals.taxblAmtC),
      taxblAmtD: s(totals.taxblAmtD),
      taxRtB: s(totals.taxRtB),
      taxAmtA: s(totals.taxAmtA),
      taxAmtB: s(totals.taxAmtB),
      taxAmtD: s(totals.taxAmtD),
      totTaxblAmt: s(totals.totTaxblAmt),
      totTaxAmt: s(totals.totTaxAmt),
      totAmt: s(totals.totAmt),
    }).toEqual({
      taxblAmtA: '1000.00',
      taxblAmtB: '4062.00',
      taxblAmtC: '0.00',
      taxblAmtD: '750.00',
      taxRtB: '18.00',
      taxAmtA: '0.00',
      taxAmtB: '619.63',
      taxAmtD: '0.00',
      totTaxblAmt: '5812.00',
      totTaxAmt: '619.63',
      totAmt: '5812.00',
    });
  });

  it('needs a rate only for labels that are used; unused labels without a rate are 0', () => {
    const totals = computeTotals([computeLine({ qty: 1, unitPrice: 118, taxTyCd: 'B' }, { B: 18 })], { B: 18 });
    expect([totals.taxRtA, totals.taxRtC, totals.taxRtD].map(s)).toEqual(['0.00', '0.00', '0.00']);
    expect(s(totals.taxAmtB)).toBe('18.00');
    expect(() => computeTotals([{ taxTyCd: 'C', taxableAmt: new DecimalJs(1) }], { B: 18 })).toThrow(/No tax rate for tax type C/);
  });

  it('rejects an unknown label in a line result', () => {
    expect(() => computeTotals([{ taxTyCd: 'Z' as 'A', taxableAmt: new DecimalJs(1) }], RATES)).toThrow(TaxEngineError);
  });

  it('returns zeros for an empty basket', () => {
    const totals = computeTotals([], RATES);
    expect([totals.totAmt, totals.totTaxAmt, totals.totTaxblAmt].map(s)).toEqual(['0.00', '0.00', '0.00']);
  });
});

describe('rounding edges (x.xx5, half-up)', () => {
  it.each([
    ['1.005', '1.01'],
    ['1.004', '1.00'],
    ['2.675', '2.68'],
    ['-1.005', '-1.01'],
    ['0.125', '0.13'],
  ])('round2(%s) = %s', (value, expected) => {
    expect(s(round2(value))).toBe(expected);
  });

  it('rounds the discount and supply amounts half-up', () => {
    // 3 × 0.335 = 1.005 → 1.01; 1.01 × 50 % = 0.505 → 0.51
    const line = computeLine({ qty: 3, unitPrice: '0.335', discountRate: 50, taxTyCd: 'B' }, RATES);
    expect([line.supplyAmt, line.discountAmt, line.taxableAmt].map(s)).toEqual(['1.01', '0.51', '0.50']);
  });

  it('rounds a tax of exactly x.xx5 up', () => {
    // 3.33 × 18 / 118 = 0.507966… → 0.51; 0.295 × 18 / 118 = 0.045 exactly → 0.05
    expect(s(taxFromInclusive('3.33', 18))).toBe('0.51');
    expect(s(taxFromInclusive('0.295', 18))).toBe('0.05');
  });
});

describe('property: totAmt equals the sum of line totals', () => {
  it('holds for 500 random baskets', () => {
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const types = ['A', 'B', 'C', 'D'];
    for (let run = 0; run < 500; run += 1) {
      const inputs: TaxLineInput[] = Array.from({ length: 1 + Math.floor(random() * 8) }, () => ({
        qty: (1 + Math.floor(random() * 5000)) / 1000,
        unitPrice: Math.floor(random() * 10_000_000) / 100,
        discountRate: Math.floor(random() * 101),
        taxTyCd: types[Math.floor(random() * 4)]!,
      }));
      const { lines, totals } = calculate(inputs, RATES);
      const sum = lines.reduce((acc, line) => acc.plus(line.totalAmt), new DecimalJs(0));
      expect(s(totals.totAmt)).toBe(sum.toFixed(2));
      expect(s(totals.totTaxblAmt)).toBe(s(totals.totAmt));
      const labelTax = totals.taxAmtA.plus(totals.taxAmtB).plus(totals.taxAmtC).plus(totals.taxAmtD);
      expect(s(totals.totTaxAmt)).toBe(labelTax.toFixed(2));
    }
  });
});

describe('validation', () => {
  it.each([
    [{ qty: 0, unitPrice: 1, taxTyCd: 'B' }, 'QTY_INVALID'],
    [{ qty: -1, unitPrice: 1, taxTyCd: 'B' }, 'QTY_INVALID'],
    [{ qty: 1, unitPrice: -1, taxTyCd: 'B' }, 'PRICE_INVALID'],
    [{ qty: 1, unitPrice: 1, discountRate: -1, taxTyCd: 'B' }, 'DISCOUNT_INVALID'],
    [{ qty: 1, unitPrice: 1, discountRate: 101, taxTyCd: 'B' }, 'DISCOUNT_INVALID'],
    [{ qty: 1, unitPrice: 1, taxTyCd: 'E' }, 'TAX_TYPE_UNKNOWN'],
    [{ qty: 'abc', unitPrice: 1, taxTyCd: 'B' }, 'NUMBER_INVALID'],
    [{ qty: Infinity, unitPrice: 1, taxTyCd: 'B' }, 'NUMBER_INVALID'],
  ] as [TaxLineInput, string][])('rejects %o with %s', (input, code) => {
    expect(() => computeLine(input, RATES)).toThrow(expect.objectContaining({ code }));
  });

  it('needs the rate of the line tax type', () => {
    expect(() => computeLine({ qty: 1, unitPrice: 1, taxTyCd: 'C' }, { B: 18 })).toThrow(expect.objectContaining({ code: 'TAX_RATE_MISSING' }));
  });

  it('accepts Prisma-like decimal objects and a free (zero-price) service', () => {
    const prismaLike = { toString: () => '1180.00' };
    const line = computeLine({ qty: { toString: () => '1' }, unitPrice: prismaLike, taxTyCd: 'B' }, { B: { toString: () => '18.00' } });
    expect(s(line.taxAmt)).toBe('180.00');
    expect(s(computeLine({ qty: 1, unitPrice: 0, taxTyCd: 'B' }, RATES).taxAmt)).toBe('0.00');
  });
});

describe('toVsdcNumbers', () => {
  it('gives the same keys as numbers with 2 decimals', () => {
    const totals = computeTotals([computeLine({ qty: 1, unitPrice: '250000', taxTyCd: 'B' }, RATES)], RATES);
    const numbers = toVsdcNumbers(totals);
    expect(numbers).toEqual({
      taxblAmtA: 0,
      taxblAmtB: 250000,
      taxblAmtC: 0,
      taxblAmtD: 0,
      taxRtA: 0,
      taxRtB: 18,
      taxRtC: 0,
      taxRtD: 0,
      taxAmtA: 0,
      taxAmtB: 38135.59,
      taxAmtC: 0,
      taxAmtD: 0,
      totTaxblAmt: 250000,
      totTaxAmt: 38135.59,
      totAmt: 250000,
    });
    expect(toVsdcTotals).toBe(toVsdcNumbers);
    expect(toVsdcNumber('7627.115')).toBe(7627.12);
  });
});
