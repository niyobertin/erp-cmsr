import { describe, expect, it } from 'vitest';
import { formatAmount, formatQty } from './format.js';
describe('formatAmount (RRA #19: at least 13 digits incl. 2 decimals)', () => {
    it.each([
        ['99999999999.99', '99,999,999,999.99'],
        ['999999999999999.99', '999,999,999,999,999.99'],
        ['0', '0.00'],
        ['1180', '1,180.00'],
        ['1234.005', '1,234.01'],
        ['-36139.5', '-36,139.50'],
        ['-0.001', '0.00'],
    ])('%s → %s', (value, expected) => {
        expect(formatAmount(value)).toBe(expected);
    });
    it('never goes through a float (no 0.1 + 0.2 style errors)', () => {
        expect(formatAmount('12345678901234.565')).toBe('12,345,678,901,234.57');
        expect(formatAmount(null)).toBe('0.00');
    });
});
describe('formatQty', () => {
    it('keeps up to 3 decimals without trailing zeros', () => {
        expect(formatQty('1.250')).toBe('1.25');
        expect(formatQty('0.2555')).toBe('0.256');
        expect(formatQty('12.000')).toBe('12');
    });
});
//# sourceMappingURL=format.test.js.map