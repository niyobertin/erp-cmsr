export { formatAmount } from '../items/format.js';
/** Formats a decimal string quantity ("1234.500" → "1,234.5") without converting it to a float. */
export declare function formatQty(value: string): string;
/** Kigali date-time for tables. */
export declare function formatDateTime(iso: string): string;
/** Name of an RRA code from the synced list (the code alone while loading). */
export declare function useCodeNames(cls: string): (cd: string) => string;
/**
 * Words for a stock in/out type (code class 12): our fixed label for adjustment, discarding and
 * processing types, otherwise the RRA name, otherwise the code while the list loads.
 */
export declare function useStockTypeNames(): (cd: string) => string;
