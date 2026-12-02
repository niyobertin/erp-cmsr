/** Formats a decimal string for display ("1234.5" → "1,234.50") without converting money to a float. */
export function formatAmount(value) {
    const [whole = '0', fraction = '00'] = value.split('.');
    return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction.padEnd(2, '0')}`;
}
//# sourceMappingURL=format.js.map