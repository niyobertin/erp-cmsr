import { Decimal } from './money.js';
/**
 * Price groups (CMSR-36). An item has a VAT-inclusive defaultPrice and optional priceL1..priceL5;
 * Customer.priceGroup (1–5, step 23) picks the level the POS uses.
 */
export declare const PRICE_GROUPS: readonly [1, 2, 3, 4, 5];
export type PriceGroup = (typeof PRICE_GROUPS)[number];
export declare const isPriceGroup: (value: unknown) => value is PriceGroup;
type Amount = Decimal.Value | {
    toString(): string;
};
export type PricedItem = {
    defaultPrice: Amount;
    priceL1?: Amount | null;
    priceL2?: Amount | null;
    priceL3?: Amount | null;
    priceL4?: Amount | null;
    priceL5?: Amount | null;
};
/**
 * The unit price for a customer: priceL{n} when the group is given and that level is set and > 0,
 * otherwise defaultPrice. Returned as a Decimal rounded to 2 places (never a float).
 */
export declare function resolvePrice(item: PricedItem, priceGroup?: PriceGroup | null): Decimal;
/** Which price was used: the group number, or null for defaultPrice. */
export declare function appliedPriceGroup(item: PricedItem, priceGroup?: PriceGroup | null): PriceGroup | null;
export {};
