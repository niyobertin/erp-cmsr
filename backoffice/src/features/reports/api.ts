import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DetailedReportKind, ReportFormat, ReportTableDto, PluGrouping, PluReportDto, MarginGrouping, MarginReportDto, StockValuationDto, XReportDto, ZReportDto, ZReportListDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';
import { downloadFile } from '../../lib/download.js';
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

/* ---------- X and Z reports (CMSR-76) ---------- */
export function useXReport(enabled = true) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'x'],
    queryFn: () => api.get<XReportDto>('/api/v1/reports/x'),
    enabled: enabled && branch !== '',
  });
}

export function useZReports(page: number) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'z', page],
    queryFn: () => api.get<ZReportListDto>(`/api/v1/reports/z?${toQueryString({ page, pageSize: 25 })}`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export const useCreateZReport = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: () => api.post<ZReportDto>('/api/v1/reports/z', {}), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports'] }) });
};
export const usePrintXReport = () => useMutation({ mutationFn: () => api.post<XReportDto>('/api/v1/reports/x/print', {}) });

export type PluFilter = { from: string; to: string; groupBy: PluGrouping };
export function usePluReport(filter: PluFilter, enabled: boolean) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'plu', filter],
    queryFn: () => api.get<PluReportDto>(`/api/v1/reports/plu?${toQueryString(filter)}`),
    placeholderData: keepPreviousData,
    enabled: enabled && branch !== '',
  });
}

/* ---------- Detailed reports (CMSR-78) ---------- */
export type DetailedFilter = { from: string; to: string; q?: string; salesType?: string; groupBy?: string };
export function useDetailedReport(kind: DetailedReportKind, filter: DetailedFilter, enabled: boolean) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'detailed', kind, filter],
    queryFn: () => api.get<ReportTableDto>(`/api/v1/reports/detailed/${kind}?${toQueryString(filter)}`),
    placeholderData: keepPreviousData,
    enabled: enabled && branch !== '',
  });
}
export const downloadDetailedReport = (kind: DetailedReportKind, filter: DetailedFilter, format: Exclude<ReportFormat, 'json'>) =>
  downloadFile(`/api/v1/reports/detailed/${kind}?${toQueryString({ ...filter, format })}`, `${kind}-${filter.from}-${filter.to}.${format}`);
