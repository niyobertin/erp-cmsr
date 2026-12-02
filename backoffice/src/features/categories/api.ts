import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CategoryDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export function useCategories(includeInactive = false) {
  return useQuery({
    queryKey: ['categories', { includeInactive }],
    queryFn: async () =>
      (await api.get<{ data: CategoryDto[] }>(`/api/v1/categories?includeInactive=${includeInactive}`)).data,
    staleTime: 60_000,
  });
}

function useCategoryMutation<TInput>(send: (input: TInput) => Promise<CategoryDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['categories'] }),
  });
}

export const useCreateCategory = () =>
  useCategoryMutation((input: { name: string; parentId: string | null }) =>
    api.post<CategoryDto>('/api/v1/categories', input),
  );
export const useUpdateCategory = () =>
  useCategoryMutation((input: { id: string; name: string; parentId: string | null }) =>
    api.put<CategoryDto>(`/api/v1/categories/${input.id}`, { name: input.name, parentId: input.parentId }),
  );
export const useSetCategoryActive = () =>
  useCategoryMutation((input: { id: string; active: boolean }) =>
    api.patch<CategoryDto>(`/api/v1/categories/${input.id}/active`, { active: input.active }),
  );
