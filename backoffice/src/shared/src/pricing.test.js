import { describe, expect, it } from 'vitest';
import { appliedPriceGroup, resolvePrice } from './pricing.js';
const item = { defaultPrice: '1000', priceL1: '900.50', priceL2: '850', priceL3: null, priceL4: '0', priceL5: '' };
describe('resolvePrice (CMSR-36)', () => {
    it('uses the level of the price group when it is set and > 0', () => {
        expect(resolvePrice(item, 2).toFixed(2)).toBe('850.00');
        expect(resolvePrice(item, 1).toFixed(2)).toBe('900.50');
        expect(appliedPriceGroup(item, 2)).toBe(2);
    });
    it('falls back to defaultPrice when the level is null, empty or 0, or no group is given', () => {
        for (const group of [3, 4, 5]) {
            expect(resolvePrice(item, group).toFixed(2)).toBe('1000.00');
            expect(appliedPriceGroup(item, group)).toBeNull();
        }
        expect(resolvePrice(item).toFixed(2)).toBe('1000.00');
        expect(resolvePrice(item, null).toFixed(2)).toBe('1000.00');
    });
    it('accepts Decimal-like objects and rounds half up to 2 decimals', () => {
        const decimalLike = (value) => ({ toString: () => value });
        expect(resolvePrice({ defaultPrice: decimalLike('10.005'), priceL2: decimalLike('7.125') }, 2).toFixed(2)).toBe('7.13');
        expect(resolvePrice({ defaultPrice: decimalLike('10.005') }, 2).toFixed(2)).toBe('10.01');
    });
});
//# sourceMappingURL=pricing.test.js.map