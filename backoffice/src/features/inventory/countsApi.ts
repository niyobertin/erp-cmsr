import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClosingStockDto,
  CreateStockCountInput,
  LowStockRowDto,
  SaveStockCountLinesInput,
  StockBatchDto,
  StockCountDetailDto,
  StockCountDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { toQueryString } from './api.js';

/** Counts, closing stock, batches and low stock are branch data: the key carries the active branch. */
const useBranchKey = () => useAuth().activeBranchId ?? '';

export function useStockCounts(page: number, status?: string) {
  const branch = useBranchKey();
  return useQuery({
    queryKey: ['stock', branch, 'counts', { page, status }],
    queryFn: () => api.get<{ data: StockCountDto[]; page: number; pageSize: number; total: number }>(`/api/v1/stock/counts?${toQueryString({ page, pageSize: 25, status })}`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export function useStockCount(id: string | null, q = '') {
  const branch = useBranchKey();
  return useQuery({
    queryKey: ['stock', branch, 'counts', id, q],
    queryFn: () => api.get<StockCountDetailDto>(`/api/v1/stock/counts/${id}?${toQueryString({ q })}`),
    enabled: branch !== '' && id !== null,
    placeholderData: keepPreviousData,
  });
}

function useCountMutation<T, R>(send: (input: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stock'] }) });
}

export const useCreateCount = () => useCountMutation((input: CreateStockCountInput) => api.post<StockCountDetailDto>('/api/v1/stock/counts', input));
export const useSaveCountLines = () =>
  useCountMutation((input: { id: string } & SaveStockCountLinesInput) => api.put<StockCountDetailDto>(`/api/v1/stock/counts/${input.id}/lines`, { lines: input.lines }));
export const usePostCount = () => useCountMutation((id: string) => api.post<StockCountDetailDto>(`/api/v1/stock/counts/${id}/post`, {}));

export function useClosingStock(date: string, warehouseId: string) {
  const branch = useBranchKey();
  return useQuery({
    queryKey: ['stock', branch, 'closing', date, warehouseId],
    queryFn: () => api.get<ClosingStockDto>(`/api/v1/stock/closing?${toQueryString({ date, warehouseId })}`),
    enabled: branch !== '' && /^\d{4}-\d{2}-\d{2}$/.test(date),
    placeholderData: keepPreviousData,
  });
}

export function useBatches(expiringWithinDays: string) {
  const branch = useBranchKey();
  return useQuery({
    queryKey: ['stock', branch, 'batches', expiringWithinDays],
    queryFn: async () => (await api.get<{ data: StockBatchDto[] }>(`/api/v1/stock/batches?${toQueryString({ expiringWithinDays })}`)).data,
    enabled: branch !== '',
  });
}

export function useLowStock() {
  const branch = useBranchKey();
  return useQuery({
    queryKey: ['stock', branch, 'low'],
    queryFn: async () => (await api.get<{ data: LowStockRowDto[] }>('/api/v1/stock/low')).data,
    enabled: branch !== '',
  });
}
