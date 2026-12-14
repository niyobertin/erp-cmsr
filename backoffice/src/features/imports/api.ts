import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ImportListDto, ImportSyncDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

export type ImportsFilter = { status?: string; from?: string; to?: string; q?: string; page?: number; pageSize?: number };

const qs = (filter: ImportsFilter) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) if (value !== undefined && value !== '') params.set(key, String(value));
  return params.toString();
};

/** Customs import declarations of the active branch (CMSR-66). */
export const useImports = (filter: ImportsFilter) =>
  useQuery({
    queryKey: ['imports', filter],
    queryFn: () => api.get<ImportListDto>(`/api/v1/imports?${qs(filter)}`),
    placeholderData: keepPreviousData,
  });

/** Pull the declarations from RRA now; lastReqDt (optional) must be later than the last successful sync. */
export function useSyncImports() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (lastReqDt?: string) => api.post<ImportSyncDto>('/api/v1/rra/sync/imports', lastReqDt ? { lastReqDt } : {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['imports'] }),
  });
}
