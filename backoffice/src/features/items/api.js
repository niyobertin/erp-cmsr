import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
function toQueryString(query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== '')
            params.set(key, String(value));
    return params.toString();
}
export function useItems(query) {
    return useQuery({
        queryKey: ['items', query],
        queryFn: () => api.get(`/api/v1/items?${toQueryString(query)}`),
        placeholderData: keepPreviousData,
    });
}
/** The class of an existing item, so the picker can show its name (exact code match). */
export function useItemClass(code) {
    return useQuery({
        queryKey: ['item-classes', 'exact', code],
        queryFn: async () => {
            const rows = (await api.get(`/api/v1/rra/item-classes?q=${encodeURIComponent(code ?? '')}&limit=5`)).data;
            return rows.find((row) => row.code === code) ?? null;
        },
        enabled: Boolean(code),
        staleTime: 10 * 60_000,
    });
}
/** Stock per branch the user is assigned to (ledger balances, CMSR-43). */
export function useItemStock(id) {
    return useQuery({
        queryKey: ['items', id, 'stock'],
        queryFn: () => api.get(`/api/v1/items/${id}/stock`),
    });
}
function useItemMutation(send) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: send,
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['items'] }),
    });
}
export const useCreateItem = () => useItemMutation((values) => api.post('/api/v1/items', values));
export const useUpdateItem = () => useItemMutation((input) => api.put(`/api/v1/items/${input.id}`, input.values));
export const useSetItemActive = () => useItemMutation((input) => api.patch(`/api/v1/items/${input.id}/active`, { active: input.active }));
export const useResyncItem = () => useItemMutation((id) => api.post(`/api/v1/items/${id}/resync`, {}));
export function useResyncFailedItems() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => api.post('/api/v1/items/resync-failed', {}),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['items'] }),
    });
}
export function useRestoreItemsFromRra() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => api.post('/api/v1/items/restore-from-rra', {}),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['items'] }),
    });
}
export function useItemComponents(id) {
    return useQuery({
        queryKey: ['items', id, 'components'],
        queryFn: () => api.get(`/api/v1/items/${id}/components`),
    });
}
export function useReplaceComponents(id) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (components) => api.put(`/api/v1/items/${id}/components`, { components }),
        onSuccess: (saved) => queryClient.setQueryData(['items', id, 'components'], saved),
    });
}
//# sourceMappingURL=api.js.map