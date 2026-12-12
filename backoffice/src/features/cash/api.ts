import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CashMovementDto,
  CashMovementListDto,
  CashShiftDto,
  CashShiftListDto,
  CloseCashShiftInput,
  CreateCashMovementInput,
  OpenCashShiftInput,
} from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/useAuth.js';

const useBranch = () => useAuth().activeBranchId ?? '';

export function useCurrentShift() {
  const branch = useBranch();
  return useQuery({
    queryKey: ['cash', branch, 'current'],
    queryFn: () => api.get<CashShiftDto | null>('/api/v1/cash/shifts/current'),
    enabled: branch !== '',
    refetchInterval: 30_000,
  });
}

export function useCashShifts(page: number, status: '' | 'OPEN' | 'CLOSED') {
  const branch = useBranch();
  return useQuery({
    queryKey: ['cash', branch, 'shifts', status, page],
    queryFn: () => api.get<CashShiftListDto>(`/api/v1/cash/shifts?status=${status}&page=${page}&pageSize=25`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export function useCashMovements(shiftId: string | undefined) {
  const branch = useBranch();
  return useQuery({
    queryKey: ['cash', branch, 'movements', shiftId ?? 'all'],
    queryFn: () => api.get<CashMovementListDto>(`/api/v1/cash/movements?shiftId=${shiftId ?? ''}&pageSize=50`),
    enabled: branch !== '',
  });
}

function useInvalidate() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ['cash'] });
}

export function useOpenShift() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: OpenCashShiftInput) => api.post<CashShiftDto>('/api/v1/cash/shifts', input),
    onSuccess: invalidate,
  });
}

export function useCloseShift(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: CloseCashShiftInput) => api.post<CashShiftDto>(`/api/v1/cash/shifts/${id}/close`, input),
    onSuccess: invalidate,
  });
}

export function useCreateMovement() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (input: CreateCashMovementInput) => api.post<CashMovementDto>('/api/v1/cash/movements', input),
    onSuccess: invalidate,
  });
}
