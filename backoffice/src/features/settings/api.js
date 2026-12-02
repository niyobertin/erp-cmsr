import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
export function useSettings() {
    return useQuery({
        queryKey: ['settings'],
        queryFn: async () => (await api.get('/api/v1/settings')).data,
    });
}
export function useUpdateSetting() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input) => api.put(`/api/v1/settings/${input.key}`, {
            value: input.value,
            reason: input.reason,
        }),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['settings'] });
            await queryClient.invalidateQueries({ queryKey: ['version'] });
        },
    });
}
export function useTaxRates() {
    return useQuery({
        queryKey: ['tax-rates'],
        queryFn: async () => (await api.get('/api/v1/tax-rates')).data,
    });
}
export function useVersion() {
    return useQuery({
        queryKey: ['version'],
        queryFn: () => api.get('/api/v1/version'),
        staleTime: 5 * 60_000,
    });
}
//# sourceMappingURL=api.js.map