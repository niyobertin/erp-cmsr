import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
function toQueryString(query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== '')
            params.set(key, String(value));
    return params.toString();
}
export function useCustomers(query, enabled = true) {
    return useQuery({
        queryKey: ['customers', query],
        queryFn: () => api.get(`/api/v1/customers?${toQueryString(query)}`),
        placeholderData: keepPreviousData,
        enabled,
    });
}
function useCustomerMutation(send) {
    const queryClient = useQueryClient();
    return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['customers'] }) });
}
export const useCreateCustomer = () => useCustomerMutation((values) => api.post('/api/v1/customers', values));
export const useUpdateCustomer = () => useCustomerMutation((input) => api.put(`/api/v1/customers/${input.id}`, input.values));
export const useSetCustomerActive = () => useCustomerMutation((input) => api.patch(`/api/v1/customers/${input.id}/active`, { active: input.active }));
/** GET /rra/taxpayers/:tin — "Check with RRA" (never cached: RRA status can change). */
export const useTaxpayerLookup = () => useMutation({ mutationFn: (tin) => api.get(`/api/v1/rra/taxpayers/${tin}`) });
//# sourceMappingURL=api.js.map