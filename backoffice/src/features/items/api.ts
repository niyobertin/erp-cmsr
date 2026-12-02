import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  BomDto,
  CreateItemInput,
  ItemClassDto,
  ItemDto,
  ItemListDto,
  ItemResyncResultDto,
  RestoreItemsResultDto,
  ItemStockDto,
  ProductType,
  UpdateItemInput,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

export type ItemsFilter = {
  q?: string;
  type?: ProductType;
  active?: boolean;
  categoryId?: string;
  page?: number;
  pageSize?: number;
};

function toQueryString(query: ItemsFilter): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
}

export function useItems(query: ItemsFilter) {
  return useQuery({
    queryKey: ['items', query],
    queryFn: () => api.get<ItemListDto>(`/api/v1/items?${toQueryString(query)}`),
    placeholderData: keepPreviousData,
  });
}

/** The class of an existing item, so the picker can show its name (exact code match). */
export function useItemClass(code: string | null) {
  return useQuery({
    queryKey: ['item-classes', 'exact', code],
    queryFn: async () => {
      const rows = (
        await api.get<{ data: ItemClassDto[] }>(
          `/api/v1/rra/item-classes?q=${encodeURIComponent(code ?? '')}&limit=5`,
        )
      ).data;
      return rows.find((row) => row.code === code) ?? null;
    },
    enabled: Boolean(code),
    staleTime: 10 * 60_000,
  });
}

/** Stock per branch the user is assigned to (ledger balances, CMSR-43). */
export function useItemStock(id: string) {
  return useQuery({
    queryKey: ['items', id, 'stock'],
    queryFn: () => api.get<ItemStockDto[]>(`/api/v1/items/${id}/stock`),
  });
}

function useItemMutation<TInput>(send: (input: TInput) => Promise<ItemDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['items'] }),
  });
}

export const useCreateItem = () =>
  useItemMutation((values: CreateItemInput) => api.post<ItemDto>('/api/v1/items', values));
export const useUpdateItem = () =>
  useItemMutation((input: { id: string; values: UpdateItemInput }) =>
    api.put<ItemDto>(`/api/v1/items/${input.id}`, input.values),
  );
export const useSetItemActive = () =>
  useItemMutation((input: { id: string; active: boolean }) =>
    api.patch<ItemDto>(`/api/v1/items/${input.id}/active`, { active: input.active }),
  );

export const useResyncItem = () =>
  useItemMutation((id: string) => api.post<ItemDto>(`/api/v1/items/${id}/resync`, {}));

export function useResyncFailedItems() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ItemResyncResultDto>('/api/v1/items/resync-failed', {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['items'] }),
  });
}

export function useRestoreItemsFromRra() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<RestoreItemsResultDto>('/api/v1/items/restore-from-rra', {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['items'] }),
  });
}

export function useItemComponents(id: string) {
  return useQuery({
    queryKey: ['items', id, 'components'],
    queryFn: () => api.get<BomDto>(`/api/v1/items/${id}/components`),
  });
}

export function useReplaceComponents(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (components: { componentItemId: string; qty: string }[]) =>
      api.put<BomDto>(`/api/v1/items/${id}/components`, { components }),
    onSuccess: (saved) => queryClient.setQueryData(['items', id, 'components'], saved),
  });
}
