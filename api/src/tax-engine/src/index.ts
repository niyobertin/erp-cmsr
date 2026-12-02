/**
 * @cmsr/tax-engine (CMSR-57, RRA #45, #47): the ONLY place that computes tax numbers in ERP-CMSR. The
 * POS preview, invoice save, stock movements and reports all call these functions.
 *
 * Prices are VAT-inclusive; tax is extracted from the amount:
 *   tax = round2(taxable × rate / (100 + rate)), ROUND_HALF_UP (< 5 down, ≥ 5 up; away from zero for
 *   negative amounts, so refunds mirror sales exactly).
 * The label tax on a receipt is computed on the label total (not the sum of rounded line taxes),
 * matching the CIS spec examples.
 *
 * Pure TypeScript: no Express, Prisma or I/O. Rates come from the caller (TaxRate, synced from RRA code
 * class 04), never hard-coded. Inputs accept numbers, strings, decimal.js or Prisma Decimal values.
 */
import { Decimal as DecimalJs } from 'decimal.js';

/** decimal.js copy with this engine's settings, independent of any global Decimal configuration. */
const D = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP });
export type Decimal = DecimalJs;
/** Anything that prints as a decimal number: number, string, decimal.js or Prisma.Decimal. */
export type DecimalLike = number | string | { toString(): string };

export const TAX_TYPES = ['A', 'B', 'C', 'D'] as const;
export type TaxType = (typeof TAX_TYPES)[number];
export type TaxRates = Partial<Record<TaxType, DecimalLike>> | Record<string, DecimalLike>;

export class TaxEngineError extends Error {
  public constructor(
    public readonly code: 'QTY_INVALID' | 'PRICE_INVALID' | 'DISCOUNT_INVALID' | 'TAX_TYPE_UNKNOWN' | 'TAX_RATE_MISSING' | 'NUMBER_INVALID',
    message: string,
  ) {
    super(message);
    this.name = 'TaxEngineError';
  }
}

function dec(value: DecimalLike, field: string): Decimal {
  try {
    const result = new D(typeof value === 'number' ? value : String(value));
    if (!result.isFinite()) throw new Error('not finite');
    return result;
  } catch {
    throw new TaxEngineError('NUMBER_INVALID', `${field} is not a number: ${String(value)}`);
  }
}

/** Rounds to 2 decimals, ROUND_HALF_UP. */
export function round2(value: DecimalLike): Decimal {
  return dec(value, 'value').toDecimalPlaces(2, D.ROUND_HALF_UP);
}

/** VAT contained in a VAT-inclusive amount: round2(amount × rate / (100 + rate)); 0 for a 0 % rate. */
export function taxFromInclusive(amount: DecimalLike, rate: DecimalLike): Decimal {
  const r = dec(rate, 'rate');
  if (r.isZero()) return new D(0);
  return round2(dec(amount, 'amount').times(r).dividedBy(r.plus(100)));
}

function isTaxType(value: string): value is TaxType {
  return (TAX_TYPES as readonly string[]).includes(value);
}

function rateOf(rates: TaxRates, taxTyCd: TaxType): Decimal {
  const raw = (rates as Record<string, DecimalLike | undefined>)[taxTyCd];
  if (raw === undefined || raw === null) throw new TaxEngineError('TAX_RATE_MISSING', `No tax rate for tax type ${taxTyCd}`);
  return dec(raw, `rate ${taxTyCd}`);
}

export interface TaxLineInput {
  qty: DecimalLike;
  unitPrice: DecimalLike;
  /** Percent, 0–100. */
  discountRate?: DecimalLike;
  taxTyCd: string;
}

export interface TaxLineResult {
  taxTyCd: TaxType;
  supplyAmt: Decimal;
  discountAmt: Decimal;
  taxableAmt: Decimal;
  taxAmt: Decimal;
  totalAmt: Decimal;
}

export interface TaxTotals {
  taxblAmtA: Decimal;
  taxblAmtB: Decimal;
  taxblAmtC: Decimal;
  taxblAmtD: Decimal;
  taxRtA: Decimal;
  taxRtB: Decimal;
  taxRtC: Decimal;
  taxRtD: Decimal;
  taxAmtA: Decimal;
  taxAmtB: Decimal;
  taxAmtC: Decimal;
  taxAmtD: Decimal;
  totTaxblAmt: Decimal;
  totTaxAmt: Decimal;
  totAmt: Decimal;
}

/**
 * One line: supplyAmt = qty × unitPrice; discountAmt = round2(supplyAmt × discountRate / 100);
 * taxableAmt = supplyAmt − discountAmt; taxAmt = round2(taxableAmt × rate / (100 + rate));
 * totalAmt = taxableAmt (VAT-inclusive). Refund callers pass a positive qty.
 */
export function computeLine(input: TaxLineInput, rates: TaxRates): TaxLineResult {
  const qty = dec(input.qty, 'qty');
  if (qty.lte(0)) throw new TaxEngineError('QTY_INVALID', 'Quantity must be greater than 0');
  const unitPrice = dec(input.unitPrice, 'unitPrice');
  if (unitPrice.isNegative()) throw new TaxEngineError('PRICE_INVALID', 'Unit price cannot be negative');
  const discountRate = dec(input.discountRate ?? 0, 'discountRate');
  if (discountRate.isNegative() || discountRate.gt(100)) throw new TaxEngineError('DISCOUNT_INVALID', 'Discount must be between 0 and 100 %');
  if (!isTaxType(input.taxTyCd)) throw new TaxEngineError('TAX_TYPE_UNKNOWN', `Unknown tax type ${input.taxTyCd}`);
  const rate = rateOf(rates, input.taxTyCd);

  const supplyAmt = round2(qty.times(unitPrice));
  const discountAmt = round2(supplyAmt.times(discountRate).dividedBy(100));
  const taxableAmt = supplyAmt.minus(discountAmt);
  return {
    taxTyCd: input.taxTyCd,
    supplyAmt,
    discountAmt,
    taxableAmt,
    taxAmt: taxFromInclusive(taxableAmt, rate),
    totalAmt: taxableAmt,
  };
}

/**
 * Receipt totals: taxable amount per label A–D; label tax = round2 on the label total; totTaxAmt =
 * Σ label taxes; totTaxblAmt = totAmt = Σ taxable. A rate is required for every label a line uses;
 * labels nobody uses take their rate when given, else 0.
 */
export function computeTotals(lines: readonly Pick<TaxLineResult, 'taxTyCd' | 'taxableAmt'>[], rates: TaxRates): TaxTotals {
  const taxable: Record<TaxType, Decimal> = { A: new D(0), B: new D(0), C: new D(0), D: new D(0) };
  const used = new Set<TaxType>();
  for (const line of lines) {
    if (!isTaxType(line.taxTyCd)) throw new TaxEngineError('TAX_TYPE_UNKNOWN', `Unknown tax type ${line.taxTyCd}`);
    taxable[line.taxTyCd] = taxable[line.taxTyCd].plus(dec(line.taxableAmt, 'taxableAmt'));
    used.add(line.taxTyCd);
  }
  const rate = (type: TaxType): Decimal =>
    used.has(type) || (rates as Record<string, unknown>)[type] !== undefined ? rateOf(rates, type) : new D(0);
  const rt = { A: rate('A'), B: rate('B'), C: rate('C'), D: rate('D') };
  const tax = {
    A: taxFromInclusive(taxable.A, rt.A),
    B: taxFromInclusive(taxable.B, rt.B),
    C: taxFromInclusive(taxable.C, rt.C),
    D: taxFromInclusive(taxable.D, rt.D),
  };
  const totTaxblAmt = round2(taxable.A.plus(taxable.B).plus(taxable.C).plus(taxable.D));
  return {
    taxblAmtA: round2(taxable.A),
    taxblAmtB: round2(taxable.B),
    taxblAmtC: round2(taxable.C),
    taxblAmtD: round2(taxable.D),
    taxRtA: rt.A,
    taxRtB: rt.B,
    taxRtC: rt.C,
    taxRtD: rt.D,
    taxAmtA: tax.A,
    taxAmtB: tax.B,
    taxAmtC: tax.C,
    taxAmtD: tax.D,
    totTaxblAmt,
    totTaxAmt: tax.A.plus(tax.B).plus(tax.C).plus(tax.D),
    totAmt: totTaxblAmt,
  };
}

/** Lines and totals in one call (AGENTS §7 `calculate()`). */
export function calculate(lines: readonly TaxLineInput[], rates: TaxRates): { lines: TaxLineResult[]; totals: TaxTotals } {
  const results = lines.map((line) => computeLine(line, rates));
  return { lines: results, totals: computeTotals(results, rates) };
}

export type VsdcTaxTotals = { [K in keyof TaxTotals]: number };

/** The same keys as plain numbers with 2 decimals, for saveSales / savePurchases payloads. */
export function toVsdcNumbers(totals: TaxTotals): VsdcTaxTotals {
  const out = {} as VsdcTaxTotals;
  for (const key of Object.keys(totals) as (keyof TaxTotals)[]) out[key] = toVsdcNumber(totals[key]);
  return out;
}

/** AGENTS §7 name for toVsdcNumbers. */
export const toVsdcTotals = toVsdcNumbers;

/** One amount as a number with 2 decimals (VSDC JSON). */
export function toVsdcNumber(value: DecimalLike): number {
  return Number(round2(value).toFixed(2));
}
