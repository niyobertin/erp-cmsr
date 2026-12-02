import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateRoleInput, PermissionDto, RoleDto, UpdateRoleInput } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export function useRoles() {
  return useQuery({
    queryKey: ['roles'],
    queryFn: async () => (await api.get<{ data: RoleDto[] }>('/api/v1/roles')).data,
  });
}

export function usePermissions() {
  return useQuery({
    queryKey: ['permissions'],
    queryFn: async () => (await api.get<{ data: PermissionDto[] }>('/api/v1/permissions')).data,
    staleTime: Infinity,
  });
}

export function useSaveRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; values: CreateRoleInput | UpdateRoleInput }) =>
      input.id
        ? api.put<RoleDto>(`/api/v1/roles/${input.id}`, input.values)
        : api.post<RoleDto>('/api/v1/roles', input.values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['roles'] });
      // The signed-in user's own role may have changed.
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
  });
}
