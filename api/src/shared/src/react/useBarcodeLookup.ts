import { useCallback, useRef, useState } from 'react';
import { ApiClientError, type ApiClient } from '../api-client.js';
import type { ItemLookupDto } from '../items.js';
import type { PriceGroup } from '../pricing.js';

export type BarcodeLookupState =
  | { status: 'idle' }
  | { status: 'loading'; barcode: string }
  | { status: 'found'; barcode: string; result: ItemLookupDto }
  /** No item has this barcode (404 ITEM_NOT_FOUND). */
  | { status: 'not-found'; barcode: string; message: string }
  /** The item exists but is deactivated (422 ITEM_INACTIVE). */
  | { status: 'inactive'; barcode: string; message: string }
  | { status: 'error'; barcode: string; message: string };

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
export function useBarcodeLookup({ api, priceGroup }: UseBarcodeLookupOptions) {
  const [state, setState] = useState<BarcodeLookupState>({ status: 'idle' });
  const latest = useRef(0);

  const lookup = useCallback(
    async (raw: string): Promise<ItemLookupDto | null> => {
      const barcode = raw.trim();
      if (!barcode) {
        setState({ status: 'idle' });
        return null;
      }
      const ticket = ++latest.current;
      setState({ status: 'loading', barcode });
      const params = new URLSearchParams({ barcode });
      if (priceGroup) params.set('priceGroup', String(priceGroup));
      try {
        const result = await api.get<ItemLookupDto>(`/api/v1/items/lookup?${params.toString()}`);
        if (ticket === latest.current) setState({ status: 'found', barcode, result });
        return result;
      } catch (caught) {
        if (ticket !== latest.current) return null;
        const message = caught instanceof Error ? caught.message : 'Lookup failed';
        if (caught instanceof ApiClientError && caught.code === 'ITEM_NOT_FOUND') setState({ status: 'not-found', barcode, message });
        else if (caught instanceof ApiClientError && caught.code === 'ITEM_INACTIVE') setState({ status: 'inactive', barcode, message });
        else setState({ status: 'error', barcode, message });
        return null;
      }
    },
    [api, priceGroup],
  );

  const reset = useCallback(() => {
    latest.current += 1;
    setState({ status: 'idle' });
  }, []);

  return { lookup, state, reset };
}
