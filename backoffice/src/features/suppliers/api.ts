import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateSupplierInput, SupplierDto, SupplierItemMapDto, SupplierListDto, UpdateSupplierInput } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export type SuppliersFilter = { q?: string; active?: boolean; page?: number; pageSize?: number };

function toQueryString(query: SuppliersFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
}

export function useSuppliers(query: SuppliersFilter) {
  return useQuery({
    queryKey: ['suppliers', query],
    queryFn: () => api.get<SupplierListDto>(`/api/v1/suppliers?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
}

function useSupplierMutation<TInput, TResult>(send: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['suppliers'] }) });
}

export const useCreateSupplier = () => useSupplierMutation((values: CreateSupplierInput) => api.post<SupplierDto>('/api/v1/suppliers', values));
export const useUpdateSupplier = () =>
  useSupplierMutation((input: { id: string; values: UpdateSupplierInput }) => api.put<SupplierDto>(`/api/v1/suppliers/${input.id}`, input.values));
export const useSetSupplierActive = () =>
  useSupplierMutation((input: { id: string; active: boolean }) => api.patch<SupplierDto>(`/api/v1/suppliers/${input.id}/active`, { active: input.active }));

export function useSupplierItemMaps(supplierId: string) {
  return useQuery({
    queryKey: ['suppliers', supplierId, 'item-maps'],
    queryFn: () => api.get<{ data: SupplierItemMapDto[] }>(`/api/v1/suppliers/${supplierId}/item-maps`),
  });
}
export const useUpsertSupplierItemMap = (supplierId: string) =>
  useSupplierMutation((input: { supplierItemCd: string; itemId: string }) =>
    api.post<SupplierItemMapDto>(`/api/v1/suppliers/${supplierId}/item-maps`, input),
  );
export const useDeleteSupplierItemMap = (supplierId: string) =>
  useSupplierMutation((supplierItemCd: string) =>
    api.delete<void>(`/api/v1/suppliers/${supplierId}/item-maps/${encodeURIComponent(supplierItemCd)}`),
  );
