import { type ApiClient } from '../api-client.js';
import type { ItemLookupDto } from '../items.js';
import type { PriceGroup } from '../pricing.js';
export type BarcodeLookupState = {
    status: 'idle';
} | {
    status: 'loading';
    barcode: string;
} | {
    status: 'found';
    barcode: string;
    result: ItemLookupDto;
}
/** No item has this barcode (404 ITEM_NOT_FOUND). */
 | {
    status: 'not-found';
    barcode: string;
    message: string;
}
/** The item exists but is deactivated (422 ITEM_INACTIVE). */
 | {
    status: 'inactive';
    barcode: string;
    message: string;
} | {
    status: 'error';
    barcode: string;
    message: string;
};
export type UseBarcodeLookupOptions = {
    /** Authenticated API client (sends the token and x-branch-id). */
    api: ApiClient;
    /** Customer price group 1–5; until customers exist (step 23) the POS passes it explicitly. */
    priceGroup?: PriceGroup | null;
};
/**
 * POS barcode scan (CMSR-36): `const { lookup, state, reset } = useBarcodeLookup({ api, priceGroup })`.
 * `lookup(barcode)` calls GET /api/v1/items/lookup and resolves with the item and its price, or null
 * when not found / inactive / failed (`state` says which). A newer scan wins over a slower older one.
 */
export declare function useBarcodeLookup({ api, priceGroup }: UseBarcodeLookupOptions): {
    lookup: (raw: string) => Promise<ItemLookupDto | null>;
    state: BarcodeLookupState;
    reset: () => void;
};
