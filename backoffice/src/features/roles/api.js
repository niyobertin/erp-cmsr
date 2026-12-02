import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
export function useRoles() {
    return useQuery({
        queryKey: ['roles'],
        queryFn: async () => (await api.get('/api/v1/roles')).data,
    });
}
export function usePermissions() {
    return useQuery({
        queryKey: ['permissions'],
        queryFn: async () => (await api.get('/api/v1/permissions')).data,
        staleTime: Infinity,
    });
}
export function useSaveRole() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input) => input.id
            ? api.put(`/api/v1/roles/${input.id}`, input.values)
            : api.post('/api/v1/roles', input.values),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['roles'] });
            // The signed-in user's own role may have changed.
            await queryClient.invalidateQueries({ queryKey: ['me'] });
        },
    });
}
//# sourceMappingURL=api.js.map