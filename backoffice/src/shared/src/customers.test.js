import { describe, expect, it } from 'vitest';
import { createCustomerSchema, formatCustomerNo, taxpayerAddress, updateCustomerSchema } from './customers.js';
describe('formatCustomerNo', () => {
    it('pads to 9 digits and refuses out-of-range sequences', () => {
        expect(formatCustomerNo(1)).toBe('000000001');
        expect(formatCustomerNo(999_999_999)).toBe('999999999');
        expect(() => formatCustomerNo(0)).toThrow(RangeError);
        expect(() => formatCustomerNo(1_000_000_000)).toThrow(RangeError);
    });
});
describe('createCustomerSchema', () => {
    it('normalises blanks and defaults', () => {
        expect(createCustomerSchema.parse({ name: ' Jane ', tin: '', mobile: '', email: '', priceGroup: '', creditLimit: '', paymentTermDays: '' })).toEqual({
            name: 'Jane',
            isBusiness: false,
            priceGroup: null,
            creditLimit: '0',
            paymentTermDays: 0,
        });
    });
    it('requires a TIN for business customers', () => {
        const result = createCustomerSchema.safeParse({ name: 'Shop', isBusiness: true });
        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.path).toEqual(['tin']);
        expect(createCustomerSchema.safeParse({ name: 'Shop', isBusiness: true, tin: '100600570' }).success).toBe(true);
    });
    it.each([
        [{ tin: '10060057' }],
        [{ tin: '10060057a' }],
        [{ mobile: '0888123456' }],
        [{ mobile: '078812345' }],
        [{ priceGroup: 0 }],
        [{ priceGroup: 6 }],
        [{ creditLimit: '-5' }],
        [{ creditLimit: '1.234' }],
        [{ paymentTermDays: -1 }],
        [{ paymentTermDays: 1.5 }],
    ])('rejects %o', (field) => {
        expect(createCustomerSchema.safeParse({ name: 'X', ...field }).success).toBe(false);
    });
    it('refuses unknown fields; custNo is only echoed on update', () => {
        expect(createCustomerSchema.safeParse({ name: 'X', custNo: '000000001' }).success).toBe(false);
        expect(updateCustomerSchema.safeParse({ name: 'X', custNo: '000000001' }).success).toBe(true);
    });
});
describe('taxpayerAddress', () => {
    it('joins the RRA location from most to least specific, without blanks or repeats', () => {
        expect(taxpayerAddress({ location: 'KN 4 Ave', sector: 'NYARUGENGE', district: 'NYARUGENGE', province: 'KIGALI CITY' })).toBe('KN 4 Ave, NYARUGENGE, KIGALI CITY');
        expect(taxpayerAddress({ location: null, sector: ' ', district: 'GASABO', province: null })).toBe('GASABO');
    });
});
//# sourceMappingURL=customers.test.js.map