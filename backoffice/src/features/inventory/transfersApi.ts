import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateTransfer,
  ReceiveTransfer,
  StockTransferDto,
  StockTransferListDto,
  TransferDestinationDto,
  TransferSyncDto,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { toQueryString } from './api.js';

export type TransfersFilter = { direction?: 'in' | 'out'; status?: string; page?: number; pageSize?: number };

/** Transfers are branch data: the key carries the active branch so switching branch refetches. */
const useBranchKey = () => useAuth().activeBranchId ?? '';

export function useTransfers(filter: TransfersFilter) {
  const branch = useBranchKey();
  return useQuery({
    queryKey: ['stock', branch, 'transfers', filter],
    queryFn: () => api.get<StockTransferListDto>(`/api/v1/stock/transfers?${toQueryString(filter)}`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export function useTransferDestinations(enabled = true) {
  const branch = useBranchKey();
  return useQuery({
    queryKey: ['stock', branch, 'transfers', 'destinations'],
    queryFn: async () => (await api.get<{ data: TransferDestinationDto[] }>('/api/v1/stock/transfers/destinations')).data,
    enabled: enabled && branch !== '',
    staleTime: 5 * 60_000,
  });
}

function useTransferMutation<T, R>(send: (input: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => queryClient.invalidateQueries({ queryKey: ['stock'] }) });
}

/** Send stock to another branch (movement 13). */
export const useCreateTransfer = () => useTransferMutation((input: CreateTransfer) => api.post<StockTransferDto>('/api/v1/stock/transfers', input));

/** Confirm what arrived (movement 04). */
export const useReceiveTransfer = () =>
  useTransferMutation((input: { id: string } & ReceiveTransfer) => {
    const { id, ...body } = input;
    return api.post<StockTransferDto>(`/api/v1/stock/transfers/${id}/receive`, body);
  });

/** Ask RRA now which movements were sent to this branch. */
export const useSyncTransfers = () => useTransferMutation((_: void) => api.post<TransferSyncDto>('/api/v1/stock/transfers/sync', {}));
