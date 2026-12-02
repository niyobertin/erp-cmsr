import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ItemClassDto,
  OutboxListDto,
  OutboxRowDto,
  OutboxStatus,
  RraCodeDto,
  SyncKind,
  SyncResultDto,
  SyncStateDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

export type CodeClassRow = { cls: string; name: string; description: string | null; active: boolean; codeCount: number };

/** Codes of one RRA class. The API allows 10 minutes of caching; keep them as fresh in memory. */
export function useRraCodes(cls: string, includeInactive = false) {
  return useQuery({
    queryKey: ['rra-codes', cls, includeInactive],
    queryFn: async () =>
      (await api.get<{ data: RraCodeDto[] }>(`/api/v1/rra/codes?cls=${encodeURIComponent(cls)}${includeInactive ? '&includeInactive=true' : ''}`)).data,
    staleTime: 10 * 60_000,
    enabled: cls !== '',
  });
}

export function useCodeClasses() {
  return useQuery({
    queryKey: ['rra-code-classes'],
    queryFn: async () => (await api.get<{ data: CodeClassRow[] }>('/api/v1/rra/code-classes')).data,
  });
}

export function useSyncStates() {
  return useQuery({
    queryKey: ['rra-sync'],
    queryFn: async () => (await api.get<{ data: SyncStateDto[] }>('/api/v1/rra/sync')).data,
  });
}

export function useSyncNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (kind: SyncKind) =>
      api.post<SyncResultDto>(kind === 'codes' ? '/api/v1/rra/sync/codes' : '/api/v1/rra/sync/item-classes'),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['rra-sync'] });
      await queryClient.invalidateQueries({ queryKey: ['rra-code-classes'] });
      await queryClient.invalidateQueries({ queryKey: ['rra-codes'] });
      await queryClient.invalidateQueries({ queryKey: ['tax-rates'] });
    },
  });
}

export function useItemClassSearch(q: string, level?: number, limit = 20) {
  return useQuery({
    queryKey: ['item-classes', q, level ?? null, limit],
    queryFn: async () => {
      const params = new URLSearchParams({ q, limit: String(limit) });
      if (level !== undefined) params.set('level', String(level));
      return (await api.get<{ data: ItemClassDto[] }>(`/api/v1/rra/item-classes?${params.toString()}`)).data;
    },
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useOutbox(status: OutboxStatus, page: number, pageSize = 25) {
  return useQuery({
    queryKey: ['outbox', status, page, pageSize],
    queryFn: () => api.get<OutboxListDto>(`/api/v1/vsdc/outbox?status=${status}&page=${page}&pageSize=${pageSize}`),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  });
}

/** Counts for the sidebar badge (one small request, refreshed every 30 s and on "outbox.dead"). */
export function useOutboxCounts(enabled: boolean) {
  return useQuery({
    queryKey: ['outbox', 'counts'],
    queryFn: async () => (await api.get<OutboxListDto>('/api/v1/vsdc/outbox?pageSize=1')).counts,
    enabled,
    refetchInterval: 30_000,
  });
}

export function useRetryOutbox() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<OutboxRowDto>(`/api/v1/vsdc/outbox/${id}/retry`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['outbox'] }),
  });
}
