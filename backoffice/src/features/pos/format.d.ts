import { Decimal } from '@cmsr/shared';
/**
 * Amounts on the till (CMSR-49, RRA #19): 2 decimals with thousands separators, computed on the decimal
 * string (never a float), so any length shows exactly, e.g. "99,999,999,999.99" (13+ digits).
 */
export declare function formatAmount(value: Decimal.Value | {
    toString(): string;
} | null | undefined): string;
/** Quantities: up to 3 decimals, trailing zeros removed ("1.5", "0.255", "12"). */
export declare function formatQty(value: Decimal.Value | {
    toString(): string;
}): string;
