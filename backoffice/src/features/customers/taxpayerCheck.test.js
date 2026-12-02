import { ApiClientError } from '@cmsr/shared';
import { describe, expect, it } from 'vitest';
import { toTaxpayerCheck } from './taxpayerCheck.js';
const taxpayer = { tin: '100600570', name: 'SAMPLE TAXPAYER LTD', status: 'A', province: null, district: null, sector: null, location: null };
describe('toTaxpayerCheck ("Check with RRA")', () => {
    it('maps active, discarded, not found and other errors', () => {
        expect(toTaxpayerCheck('100600570', { taxpayer })).toEqual({ tin: '100600570', state: 'active', taxpayer });
        const discarded = new ApiClientError(422, { code: 'TAXPAYER_DISCARDED', message: 'not active', details: { taxpayer: { ...taxpayer, status: 'D' } } });
        expect(toTaxpayerCheck('100600570', { error: discarded })).toMatchObject({ state: 'discarded', taxpayer: { status: 'D' } });
        const missing = new ApiClientError(404, { code: 'TAXPAYER_NOT_FOUND', message: 'x' });
        expect(toTaxpayerCheck('123456789', { error: missing })).toMatchObject({ state: 'notFound', message: 'RRA has no taxpayer with this TIN' });
        expect(toTaxpayerCheck('123456789', { error: new Error('VSDC down') })).toMatchObject({ state: 'error', message: 'VSDC down' });
    });
});
//# sourceMappingURL=taxpayerCheck.test.js.map