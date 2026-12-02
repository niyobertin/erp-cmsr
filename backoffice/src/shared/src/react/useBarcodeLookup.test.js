// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api-client.js';
import { useBarcodeLookup } from './useBarcodeLookup.js';
const fakeApi = (get) => ({ get });
describe('useBarcodeLookup (CMSR-36)', () => {
    it('returns the item and passes the price group', async () => {
        const get = vi.fn(async () => ({ item: { id: 'i1' }, price: '850.00', priceGroup: 2, availableQty: null }));
        const { result } = renderHook(() => useBarcodeLookup({ api: fakeApi(get), priceGroup: 2 }));
        let found;
        await act(async () => {
            found = await result.current.lookup(' 600100 ');
        });
        expect(get).toHaveBeenCalledWith('/api/v1/items/lookup?barcode=600100&priceGroup=2');
        expect(found).toMatchObject({ price: '850.00' });
        expect(result.current.state).toMatchObject({ status: 'found', barcode: '600100' });
    });
    it('reports not found and inactive items', async () => {
        const errors = {
            a: new ApiClientError(404, { code: 'ITEM_NOT_FOUND', message: 'No item has the barcode a' }),
            b: new ApiClientError(422, { code: 'ITEM_INACTIVE', message: 'Deactivated' }),
        };
        const get = vi.fn(async (path) => {
            throw errors[new URLSearchParams(path.split('?')[1]).get('barcode')];
        });
        const { result } = renderHook(() => useBarcodeLookup({ api: fakeApi(get) }));
        await act(async () => {
            expect(await result.current.lookup('a')).toBeNull();
        });
        expect(result.current.state).toMatchObject({ status: 'not-found', barcode: 'a' });
        await act(async () => {
            await result.current.lookup('b');
        });
        expect(result.current.state).toMatchObject({ status: 'inactive' });
    });
});
//# sourceMappingURL=useBarcodeLookup.test.js.map