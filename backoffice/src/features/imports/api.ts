import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApproveImportInput, CancelImportInput, ImportItemDto, ImportListDto, ImportSyncDto, MapImportInput } from '@cmsr/shared';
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

/** Map, approve or cancel a declaration (CMSR-67). Every decision refreshes the inbox. */
function useImportDecision<T>(send: (input: T) => Promise<ImportItemDto>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['imports'] });
      // Approving puts goods into stock.
      await queryClient.invalidateQueries({ queryKey: ['stock'] });
    },
  });
}
export const useMapImport = () => useImportDecision((input: { id: string } & MapImportInput) => api.post<ImportItemDto>(`/api/v1/imports/${input.id}/map`, withoutId(input)));
export const useApproveImport = () => useImportDecision((input: { id: string } & ApproveImportInput) => api.post<ImportItemDto>(`/api/v1/imports/${input.id}/approve`, withoutId(input)));
export const useCancelImport = () => useImportDecision((input: { id: string } & CancelImportInput) => api.post<ImportItemDto>(`/api/v1/imports/${input.id}/cancel`, withoutId(input)));

function withoutId<T extends { id: string }>({ id: _id, ...rest }: T) {
  return rest;
}
