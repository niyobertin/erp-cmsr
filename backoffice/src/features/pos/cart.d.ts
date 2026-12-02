import { Decimal, type CustomerDto, type PosItemDto, type PriceGroup } from '@cmsr/shared';
import { type ClientSectionValue } from '@cmsr/shared/react';
import { type TaxTotals } from '@cmsr/tax-engine';
/**
 * Till cart (CMSR-49), Zustand. Prices follow the buyer's price group (resolvePrice, step 19); totals
 * come from @cmsr/tax-engine, the same functions the API uses, so the screen matches the receipt.
 * Every cart has its own Idempotency-Key: a retried Pay never signs twice (step 33).
 */
export type CartLine = {
    item: PosItemDto;
    qty: string;
    discountRate: string;
};
export type CartState = {
    key: string;
    lines: CartLine[];
    client: ClientSectionValue;
    /** Price group of the sale: the customer's when one is picked, or chosen by hand; null = retail (default price). */
    priceGroup: PriceGroup | null;
    setPriceGroup: (group: PriceGroup | null) => void;
    add: (item: PosItemDto, qty?: string) => void;
    setQty: (itemId: string, qty: string) => void;
    step: (itemId: string, delta: 1 | -1) => void;
    setDiscount: (itemId: string, discountRate: string) => void;
    remove: (itemId: string) => void;
    setClient: (client: ClientSectionValue) => void;
    setCustomer: (customer: CustomerDto | null) => void;
    load: (state: {
        lines: CartLine[];
        client: ClientSectionValue;
        priceGroup?: PriceGroup | null;
    }) => void;
    clear: () => void;
};
export declare const newCartKey: () => string;
/** Quantity typed by the cashier: digits with up to 3 decimals. */
export declare const QTY_PATTERN: RegExp;
export declare const useCart: import("zustand").UseBoundStore<import("zustand").StoreApi<CartState>>;
export declare const useTrainingCart: import("zustand").UseBoundStore<import("zustand").StoreApi<CartState>>;
export type PricedLine = CartLine & {
    unitPrice: Decimal;
    total: Decimal;
    taxAmt: Decimal;
    discountAmt: Decimal;
    valid: boolean;
};
/** A customer's price group (1–5), or null for the default (retail) price. */
export declare function groupOf(customer: CustomerDto | null | undefined): PriceGroup | null;
/** Lines priced for the price group and the cart totals, with the tax engine. */
export declare function priceCart(lines: CartLine[], group: PriceGroup | null, rates: Record<string, string>): {
    lines: PricedLine[];
    totals: TaxTotals;
    count: number;
};
