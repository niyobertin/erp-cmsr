import { Decimal } from '@cmsr/shared';

/**
 * Amounts on the till (CMSR-49, RRA #19): 2 decimals with thousands separators, computed on the decimal
 * string (never a float), so any length shows exactly, e.g. "99,999,999,999.99" (13+ digits).
 */
export function formatAmount(value: Decimal.Value | { toString(): string } | null | undefined): string {
  if (value === null || value === undefined || value === '') return '0.00';
  const fixed = new Decimal(String(value)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  const negative = fixed.startsWith('-');
  const [whole, fraction] = fixed.replace('-', '').split('.') as [string, string];
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative && fixed !== '-0.00' ? '-' : ''}${grouped}.${fraction}`;
}

/** Quantities: up to 3 decimals, trailing zeros removed ("1.5", "0.255", "12"). */
export function formatQty(value: Decimal.Value | { toString(): string }): string {
  return new Decimal(String(value)).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3).replace(/\.?0+$/, '');
}
