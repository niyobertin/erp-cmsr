import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { OverviewDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

/** The management overview of a branch on a day (CMSR-79). Polls every minute; a signed sale refreshes it at once. */
export function useOverview(branchId: string | null, date: string) {
  return useQuery({
    queryKey: ['dashboard', 'overview', branchId, date],
    queryFn: () => api.get<OverviewDto>(`/api/v1/dashboard/overview?branchId=${branchId}&date=${date}`),
    placeholderData: keepPreviousData,
    enabled: Boolean(branchId),
    refetchInterval: 60_000,
  });
}
