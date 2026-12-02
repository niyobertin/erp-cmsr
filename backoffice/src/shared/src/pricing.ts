import { Decimal, money } from './money.js';

/**
 * Price groups (CMSR-36). An item has a VAT-inclusive defaultPrice and optional priceL1..priceL5;
 * Customer.priceGroup (1–5, step 23) picks the level the POS uses.
 */
export const PRICE_GROUPS = [1, 2, 3, 4, 5] as const;
export type PriceGroup = (typeof PRICE_GROUPS)[number];

export const isPriceGroup = (value: unknown): value is PriceGroup =>
  typeof value === 'number' && (PRICE_GROUPS as readonly number[]).includes(value);

type Amount = Decimal.Value | { toString(): string };

export type PricedItem = {
  defaultPrice: Amount;
  priceL1?: Amount | null;
  priceL2?: Amount | null;
  priceL3?: Amount | null;
  priceL4?: Amount | null;
  priceL5?: Amount | null;
};

const toDecimal = (value: Amount): Decimal => new Decimal(typeof value === 'object' && !(value instanceof Decimal) ? value.toString() : value);

/**
 * The unit price for a customer: priceL{n} when the group is given and that level is set and > 0,
 * otherwise defaultPrice. Returned as a Decimal rounded to 2 places (never a float).
 */
export function resolvePrice(item: PricedItem, priceGroup?: PriceGroup | null): Decimal {
  if (priceGroup != null && isPriceGroup(priceGroup)) {
    const level = item[`priceL${priceGroup}`];
    if (level !== null && level !== undefined && level !== '') {
      const price = toDecimal(level);
      if (price.greaterThan(0)) return money(price);
    }
  }
  return money(toDecimal(item.defaultPrice));
}

/** Which price was used: the group number, or null for defaultPrice. */
export function appliedPriceGroup(item: PricedItem, priceGroup?: PriceGroup | null): PriceGroup | null {
  if (priceGroup == null || !isPriceGroup(priceGroup)) return null;
  const level = item[`priceL${priceGroup}`];
  return level !== null && level !== undefined && level !== '' && toDecimal(level).greaterThan(0) ? priceGroup : null;
}
