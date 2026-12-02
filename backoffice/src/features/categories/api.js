import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';
export function useCategories(includeInactive = false) {
    return useQuery({
        queryKey: ['categories', { includeInactive }],
        queryFn: async () => (await api.get(`/api/v1/categories?includeInactive=${includeInactive}`)).data,
        staleTime: 60_000,
    });
}
function useCategoryMutation(send) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: send,
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['categories'] }),
    });
}
export const useCreateCategory = () => useCategoryMutation((input) => api.post('/api/v1/categories', input));
export const useUpdateCategory = () => useCategoryMutation((input) => api.put(`/api/v1/categories/${input.id}`, { name: input.name, parentId: input.parentId }));
export const useSetCategoryActive = () => useCategoryMutation((input) => api.patch(`/api/v1/categories/${input.id}/active`, { active: input.active }));
//# sourceMappingURL=api.js.map