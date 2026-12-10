import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { MarginGrouping, MarginReportDto, StockValuationDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { toQueryString } from '../inventory/api.js';

export type ValuationFilter = { warehouseId?: string; categoryId?: string; asOf?: string };
export type MarginFilter = { from: string; to: string; groupBy: MarginGrouping };

/** Reports are branch data: the key carries the active branch so switching branch refetches. */
export function useStockValuation(filter: ValuationFilter) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'stock-valuation', filter],
    queryFn: () => api.get<StockValuationDto>(`/api/v1/reports/stock-valuation?${toQueryString(filter)}`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export function useMarginReport(filter: MarginFilter, enabled: boolean) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'margin', filter],
    queryFn: () => api.get<MarginReportDto>(`/api/v1/reports/margin?${toQueryString(filter)}`),
    placeholderData: keepPreviousData,
    enabled: enabled && branch !== '',
  });
}
