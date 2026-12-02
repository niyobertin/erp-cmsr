import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../../lib/api.js';
/** Query string without empty values. */
export function toQueryString(query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== '' && value !== false)
            params.set(key, String(value));
    return params.toString();
}
/** Stock is branch data: every key carries the active branch so switching branch refetches. */
function useBranchKey() {
    return useAuth().activeBranchId ?? '';
}
export const fetchBalances = (query) => api.get(`/api/v1/stock/balances?${toQueryString(query)}`);
export function useWarehouses() {
    const branch = useBranchKey();
    return useQuery({
        queryKey: ['stock', branch, 'warehouses'],
        queryFn: () => api.get('/api/v1/stock/warehouses'),
        enabled: branch !== '',
        staleTime: 5 * 60_000,
    });
}
export function useStockBalances(query, enabled = true) {
    const branch = useBranchKey();
    return useQuery({
        queryKey: ['stock', branch, 'balances', query],
        queryFn: () => fetchBalances(query),
        placeholderData: keepPreviousData,
        enabled: enabled && branch !== '',
    });
}
/** Current balance of one item in one warehouse (0 when it never moved). */
export function useItemBalance(item, warehouseId) {
    const branch = useBranchKey();
    return useQuery({
        queryKey: ['stock', branch, 'balances', 'item', item?.id, warehouseId],
        queryFn: async () => {
            const page = await fetchBalances({ q: item.itemCd, warehouseId, pageSize: 20 });
            return page.data.find((row) => row.itemId === item.id && (!warehouseId || row.warehouseId === warehouseId)) ?? null;
        },
        enabled: Boolean(item) && branch !== '',
    });
}
export function useStockMovements(query) {
    const branch = useBranchKey();
    return useQuery({
        queryKey: ['stock', branch, 'movements', query],
        queryFn: () => api.get(`/api/v1/stock/movements?${toQueryString(query)}`),
        placeholderData: keepPreviousData,
        enabled: branch !== '',
    });
}
export function useStockMovement(id) {
    const branch = useBranchKey();
    return useQuery({
        queryKey: ['stock', branch, 'movement', id],
        queryFn: () => api.get(`/api/v1/stock/movements/${id}`),
        enabled: Boolean(id) && branch !== '',
    });
}
export function useStockAdjustments(query) {
    const branch = useBranchKey();
    return useQuery({
        queryKey: ['stock', branch, 'adjustments', query],
        queryFn: () => api.get(`/api/v1/stock/adjustments?${toQueryString(query)}`),
        placeholderData: keepPreviousData,
        enabled: branch !== '',
    });
}
/** Items for the pickers (active, any type; the caller filters services out). */
export function useItemSearch(q) {
    return useQuery({
        queryKey: ['items', 'stock-picker', q],
        queryFn: () => api.get(`/api/v1/items?${toQueryString({ q, active: true, pageSize: 10 })}`),
        enabled: q.length > 0,
        placeholderData: keepPreviousData,
    });
}
export function useCreateAdjustment() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input) => api.post('/api/v1/stock/adjustments', input),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stock'] }),
    });
}
export function useCreateProcessing() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input) => api.post('/api/v1/stock/processing', input),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stock'] }),
    });
}
/** Bill of materials of the item to produce (GET /items/:id/components). */
export function useBom(itemId) {
    return useQuery({
        queryKey: ['items', itemId, 'components'],
        queryFn: () => api.get(`/api/v1/items/${itemId}/components`),
        enabled: Boolean(itemId),
    });
}
//# sourceMappingURL=api.js.map