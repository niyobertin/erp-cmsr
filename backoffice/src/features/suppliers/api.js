import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
function toQueryString(query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== '')
            params.set(key, String(value));
    return params.toString();
}
export function useSuppliers(query) {
    return useQuery({
        queryKey: ['suppliers', query],
        queryFn: () => api.get(`/api/v1/suppliers?${toQueryString(query)}`),
        placeholderData: keepPreviousData,
    });
}
function useSupplierMutation(send) {
    const queryClient = useQueryClient();
    return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['suppliers'] }) });
}
export const useCreateSupplier = () => useSupplierMutation((values) => api.post('/api/v1/suppliers', values));
export const useUpdateSupplier = () => useSupplierMutation((input) => api.put(`/api/v1/suppliers/${input.id}`, input.values));
export const useSetSupplierActive = () => useSupplierMutation((input) => api.patch(`/api/v1/suppliers/${input.id}/active`, { active: input.active }));
export function useSupplierItemMaps(supplierId) {
    return useQuery({
        queryKey: ['suppliers', supplierId, 'item-maps'],
        queryFn: () => api.get(`/api/v1/suppliers/${supplierId}/item-maps`),
    });
}
export const useUpsertSupplierItemMap = (supplierId) => useSupplierMutation((input) => api.post(`/api/v1/suppliers/${supplierId}/item-maps`, input));
export const useDeleteSupplierItemMap = (supplierId) => useSupplierMutation((supplierItemCd) => api.delete(`/api/v1/suppliers/${supplierId}/item-maps/${encodeURIComponent(supplierItemCd)}`));
//# sourceMappingURL=api.js.map