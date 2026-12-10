import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AcceptIncomingPurchaseInput,
  IncomingPurchaseDetailDto,
  IncomingPurchaseListDto,
  IncomingPurchaseStatus,
  IncomingPurchaseSyncDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/useAuth.js';

const useBranch = () => useAuth().activeBranchId ?? '';

export function useIncomingPurchases(status: IncomingPurchaseStatus | '', page: number) {
  const branch = useBranch();
  return useQuery({
    queryKey: ['purchases', branch, 'incoming', status, page],
    queryFn: () => api.get<IncomingPurchaseListDto>(`/api/v1/purchases/incoming?status=${status}&page=${page}&pageSize=25`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export function useIncomingPurchase(id: string | null) {
  const branch = useBranch();
  return useQuery({
    queryKey: ['purchases', branch, 'incoming', 'detail', id],
    queryFn: () => api.get<IncomingPurchaseDetailDto>(`/api/v1/purchases/incoming/${id}`),
    enabled: branch !== '' && Boolean(id),
  });
}

function useInvalidate() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ['purchases'] });
}

export function useSyncIncoming() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: () => api.post<IncomingPurchaseSyncDto>('/api/v1/purchases/incoming/sync', {}), onSuccess: invalidate });
}

export function useAcceptIncoming(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: AcceptIncomingPurchaseInput) => api.post<IncomingPurchaseDetailDto>(`/api/v1/purchases/incoming/${id}/accept`, input),
    onSuccess: invalidate,
  });
}

export function useRejectIncoming(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (reason: string) => api.post<IncomingPurchaseDetailDto>(`/api/v1/purchases/incoming/${id}/reject`, { reason }),
    onSuccess: invalidate,
  });
}
