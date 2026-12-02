import { describe, expect, it } from 'vitest';
import { createItemSchema, formatItemCode, itemCodePrefix, updateItemSchema } from './items.js';
const valid = {
    itemClsCd: '5059690800',
    itemTyCd: 'FINISHED_PRODUCT',
    name: 'Water',
    originCountry: 'rw',
    pkgUnitCd: 'nt',
    qtyUnitCd: 'u',
    taxTyCd: 'B',
    defaultPrice: 500,
};
describe('itemCd (spec 4.17)', () => {
    it('builds the prefix from origin, type digit, packaging unit and quantity unit', () => {
        expect(itemCodePrefix({
            originCountry: 'RW',
            itemTyCd: 'FINISHED_PRODUCT',
            pkgUnitCd: 'NT',
            qtyUnitCd: 'U',
        })).toBe('RW2NTU');
        expect(itemCodePrefix({
            originCountry: 'RW',
            itemTyCd: 'RAW_MATERIAL',
            pkgUnitCd: 'NT',
            qtyUnitCd: 'BA',
        })).toBe('RW1NTBA');
        expect(itemCodePrefix({
            originCountry: 'KE',
            itemTyCd: 'SERVICE',
            pkgUnitCd: 'BX',
            qtyUnitCd: 'KGM',
        })).toBe('KE3BXKGM');
    });
    it('pads the sequence to 7 digits (RW2NTBA0000012 = Rwanda, finished, NET, barrel, #12)', () => {
        expect(formatItemCode('RW2NTBA', 12)).toBe('RW2NTBA0000012');
        expect(formatItemCode('RW2NTU', 1)).toBe('RW2NTU0000001');
        expect(formatItemCode('RW2NTU', 9_999_999)).toBe('RW2NTU9999999');
        expect(() => formatItemCode('RW2NTU', 0)).toThrow(RangeError);
        expect(() => formatItemCode('RW2NTU', 10_000_000)).toThrow(RangeError);
    });
});
describe('createItemSchema', () => {
    it('upper-cases RRA codes and keeps money as strings', () => {
        expect(createItemSchema.parse(valid)).toMatchObject({
            originCountry: 'RW',
            pkgUnitCd: 'NT',
            qtyUnitCd: 'U',
            defaultPrice: '500',
            trackExpiry: false,
        });
    });
    it('rejects a zero default price, negative group prices and expiry tracking on services', () => {
        expect(createItemSchema.safeParse({ ...valid, defaultPrice: '0.00' }).success).toBe(false);
        expect(createItemSchema.safeParse({ ...valid, priceL3: '-5' }).success).toBe(false);
        expect(createItemSchema.safeParse({ ...valid, itemTyCd: 'SERVICE', trackExpiry: true }).success).toBe(false);
        expect(createItemSchema.safeParse({ ...valid, defaultPrice: '0.01', priceL3: '0' }).success).toBe(true);
    });
    it('accepts a service without stock fields and rejects barcode, batch and safety stock on it', () => {
        const service = { ...valid, itemTyCd: 'SERVICE' };
        expect(createItemSchema.safeParse({ ...service, barcode: '', batchNo: '', safetyQty: '' }).success).toBe(true);
        for (const field of ['barcode', 'batchNo', 'safetyQty']) {
            const result = createItemSchema.safeParse({ ...service, [field]: '1' });
            expect(result.success).toBe(false);
            expect(result.error?.issues[0]?.path).toEqual([field]);
        }
    });
    it('never accepts an itemCd on create; update accepts it only as an echo', () => {
        expect(createItemSchema.safeParse({ ...valid, itemCd: 'RW2NTU0000001' }).success).toBe(false);
        expect(updateItemSchema.safeParse({ ...valid, itemCd: 'RW2NTU0000001' }).success).toBe(true);
    });
});
//# sourceMappingURL=items.test.js.map