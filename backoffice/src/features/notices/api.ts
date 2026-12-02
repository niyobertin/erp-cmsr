import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  NOTICES,
  type CompanySyncKind,
  type CompanySyncResultDto,
  type CompanySyncStateDto,
  type NoticeDto,
  type NoticeListDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';

/** Unread RRA notices for the bell. The socket invalidates it; this poll is the fallback. */
export function useUnreadNoticeCount(enabled = true) {
  return useQuery({
    queryKey: ['notices', 'unread-count'],
    queryFn: async () =>
      (await api.get<{ unread: number }>('/api/v1/rra/notices/unread-count')).unread,
    refetchInterval: NOTICES.pollMs,
    enabled,
  });
}

export function useNotices(filter: { unread?: boolean; page?: number; pageSize?: number } = {}) {
  const params = new URLSearchParams({
    page: String(filter.page ?? 1),
    pageSize: String(filter.pageSize ?? 25),
  });
  if (filter.unread !== undefined) params.set('unread', String(filter.unread));
  return useQuery({
    queryKey: ['notices', 'list', filter.unread ?? null, filter.page ?? 1, filter.pageSize ?? 25],
    queryFn: () => api.get<NoticeListDto>(`/api/v1/rra/notices?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
}

export function useMarkNoticeRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (noticeNo: number) => api.post<NoticeDto>(`/api/v1/rra/notices/${noticeNo}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notices'] }),
  });
}

export function useCompanySyncStates(enabled = true) {
  return useQuery({
    queryKey: ['rra-company-sync'],
    queryFn: async () =>
      (await api.get<{ data: CompanySyncStateDto[] }>('/api/v1/rra/sync/company')).data,
    enabled,
  });
}

/** "Sync now" for notices or the branch list (settings.manage). */
export function useCompanySync() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (kind: CompanySyncKind) =>
      api.post<CompanySyncResultDto>(`/api/v1/rra/sync/${kind}`),
    onSettled: async (_data, _error, kind) => {
      await queryClient.invalidateQueries({ queryKey: ['rra-company-sync'] });
      await queryClient.invalidateQueries({
        queryKey: kind === 'notices' ? ['notices'] : ['companies'],
      });
    },
  });
}
