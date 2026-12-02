import { STOCK_TYPE_LABELS } from '@cmsr/shared';
import { useRraCodes } from '../rra/api.js';
export { formatAmount } from '../items/format.js';
/** Formats a decimal string quantity ("1234.500" → "1,234.5") without converting it to a float. */
export function formatQty(value) {
    const negative = value.startsWith('-');
    const [whole = '0', fraction = ''] = value.replace('-', '').split('.');
    const trimmed = fraction.replace(/0+$/, '');
    return `${negative ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${trimmed ? `.${trimmed}` : ''}`;
}
/** Kigali date-time for tables. */
export function formatDateTime(iso) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
}
/** Name of an RRA code from the synced list (the code alone while loading). */
export function useCodeNames(cls) {
    const codes = useRraCodes(cls, true);
    return (cd) => codes.data?.find((code) => code.cd === cd)?.name ?? cd;
}
/**
 * Words for a stock in/out type (code class 12): our fixed label for adjustment, discarding and
 * processing types, otherwise the RRA name, otherwise the code while the list loads.
 */
export function useStockTypeNames() {
    const rraName = useCodeNames('12');
    return (cd) => STOCK_TYPE_LABELS[cd] ?? rraName(cd);
}
//# sourceMappingURL=format.js.map