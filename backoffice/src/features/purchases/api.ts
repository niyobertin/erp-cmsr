import type { CreatePurchaseInput, PurchaseDetailDto, PurchaseListDto, PurchaseReturnInput } from '@cmsr/shared';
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

export function useIncomingPurchases(status: IncomingPurchaseStatus | '', page: number, range: { from?: string; to?: string } = {}) {
  const branch = useBranch();
  return useQuery({
    queryKey: ['purchases', branch, 'incoming', status, page, range.from ?? '', range.to ?? ''],
    queryFn: () => api.get<IncomingPurchaseListDto>(`/api/v1/purchases/incoming?status=${status}&from=${range.from ?? ''}&to=${range.to ?? ''}&page=${page}&pageSize=25`),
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

/* ---------- Manual purchases and returns (CMSR-63) ---------- */

export function usePurchases(kind: '' | 'purchase' | 'return', q: string, page: number, range: { from?: string; to?: string } = {}) {
  const branch = useBranch();
  return useQuery({
    queryKey: ['purchases', branch, 'list', kind, q, page, range.from ?? '', range.to ?? ''],
    queryFn: () => api.get<PurchaseListDto>(`/api/v1/purchases?kind=${kind}&q=${encodeURIComponent(q)}&from=${range.from ?? ''}&to=${range.to ?? ''}&page=${page}&pageSize=25`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export function usePurchase(id: string | null) {
  const branch = useBranch();
  return useQuery({
    queryKey: ['purchases', branch, 'detail', id],
    queryFn: () => api.get<PurchaseDetailDto>(`/api/v1/purchases/${id}`),
    enabled: branch !== '' && Boolean(id),
  });
}

/** The Idempotency-Key is made once per opened form, so a double submit books the purchase once. */
export function useCreatePurchase(idempotencyKey: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: CreatePurchaseInput) => api.postWithHeaders<PurchaseDetailDto>('/api/v1/purchases', input, { 'Idempotency-Key': idempotencyKey }),
    onSuccess: invalidate,
  });
}

export function useReturnPurchase(id: string, idempotencyKey: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: PurchaseReturnInput) => api.postWithHeaders<PurchaseDetailDto>(`/api/v1/purchases/${id}/return`, input, { 'Idempotency-Key': idempotencyKey }),
    onSuccess: invalidate,
  });
}
