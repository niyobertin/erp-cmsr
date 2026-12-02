import { beforeEach, describe, expect, it } from 'vitest';
import { QTY_PATTERN, groupOf, priceCart, useCart } from './cart.js';
const RATES = { A: '0', B: '18', C: '0', D: '0' };
const item = (overrides = {}) => ({
    id: 'i1',
    itemCd: 'RW2NTU0000001',
    name: 'Rice (5 kg)',
    barcode: '600100',
    categoryId: null,
    itemTyCd: 'FINISHED_PRODUCT',
    taxTyCd: 'B',
    defaultPrice: '2400.00',
    priceL1: null,
    priceL2: '2200.00',
    priceL3: null,
    priceL4: null,
    priceL5: null,
    availableQty: '10.000',
    ...overrides,
});
beforeEach(() => useCart.getState().clear());
describe('cart store (CMSR-49)', () => {
    it('merges the same item, steps quantities and removes a line at 0', () => {
        const rice = item();
        useCart.getState().add(rice);
        useCart.getState().add(rice, '0.250');
        expect(useCart.getState().lines).toEqual([expect.objectContaining({ qty: '1.25' })]);
        useCart.getState().step(rice.id, -1);
        expect(useCart.getState().lines[0].qty).toBe('0.25');
        useCart.getState().step(rice.id, -1);
        expect(useCart.getState().lines).toEqual([]);
    });
    it('accepts quantities with up to 3 decimals only', () => {
        expect(QTY_PATTERN.test('1.250')).toBe(true);
        expect(QTY_PATTERN.test('1.2505')).toBe(false);
        useCart.getState().add(item());
        useCart.getState().setQty('i1', '2.3456');
        expect(useCart.getState().lines[0].qty).toBe('1');
    });
    it('gives every cart its own Idempotency-Key', () => {
        const first = useCart.getState().key;
        useCart.getState().clear();
        expect(useCart.getState().key).not.toBe(first);
    });
    it('re-prices the cart when a customer with a price group is picked', () => {
        useCart.getState().add(item(), '2');
        const retail = priceCart(useCart.getState().lines, useCart.getState().priceGroup, RATES);
        expect(retail.totals.totAmt.toFixed(2)).toBe('4800.00');
        useCart.getState().setCustomer({ id: 'c1', name: 'Shop', priceGroup: 2, mobile: null });
        expect(useCart.getState().priceGroup).toBe(2);
        const group = priceCart(useCart.getState().lines, useCart.getState().priceGroup, RATES);
        expect(group.lines[0].unitPrice.toFixed(2)).toBe('2200.00');
        expect(group.totals.totAmt.toFixed(2)).toBe('4400.00');
        expect(group.totals.taxAmtB.toFixed(2)).toBe('671.19');
        useCart.getState().setCustomer(null);
        expect(useCart.getState().priceGroup).toBeNull();
    });
    it('marks a line of quantity 0 invalid and keeps it out of the totals', () => {
        useCart.getState().add(item());
        useCart.getState().setQty('i1', '');
        const priced = priceCart(useCart.getState().lines, null, RATES);
        expect(priced.lines[0].valid).toBe(false);
        expect(priced.totals.totAmt.toFixed(2)).toBe('0.00');
        expect(groupOf({ priceGroup: 6 })).toBeNull();
    });
});
//# sourceMappingURL=cart.test.js.map