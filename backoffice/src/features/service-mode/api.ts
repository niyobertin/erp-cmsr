import { useMutation, useQuery } from '@tanstack/react-query';
import type { ServiceModeStatusDto, TinResetInput, TinResetResultDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

/** Service mode (CMSR-21): whether it is on, the current TIN and the text to type. */
export function useServiceStatus(enabled = true) {
  return useQuery({
    enabled,
    staleTime: 60_000,
    queryKey: ['service-status'],
    queryFn: () => api.get<ServiceModeStatusDto>('/api/v1/service/status'),
  });
}

export function useTinReset() {
  return useMutation({
    mutationFn: (input: TinResetInput) => api.post<TinResetResultDto>('/api/v1/service/tin-reset', input),
  });
}
