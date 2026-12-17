import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DetailedReportKind, ReportFormat, ReportSheetDto, ReportTableDto, PluGrouping, PluReportDto, MarginGrouping, MarginReportDto, StockValuationDto, XReportDto, ZReportDto, ZReportListDto } from '@cmsr/shared';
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
export type DayRange = { from: string; to: string };
export function useXReport(range: DayRange, enabled = true) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'x', range],
    queryFn: () => api.get<XReportDto>(`/api/v1/reports/x?${toQueryString(range)}`),
    enabled: enabled && branch !== '',
  });
}

export function useZReports(page: number, range: DayRange = { from: '', to: '' }) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'z', page, range],
    queryFn: () => api.get<ZReportListDto>(`/api/v1/reports/z?${toQueryString({ page, pageSize: 25, ...range })}`),
    placeholderData: keepPreviousData,
    enabled: branch !== '',
  });
}

export const useCreateZReport = () => {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: () => api.post<ZReportDto>('/api/v1/reports/z', {}), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports'] }) });
};
export const usePrintXReport = () => useMutation({ mutationFn: (range: DayRange) => api.post<XReportDto>(`/api/v1/reports/x/print?${toQueryString(range)}`, {}) });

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

/** The report as it prints (RRA template), for showing it on the page. */
export function useReportSheet(path: string, enabled: boolean) {
  const branch = useAuth().activeBranchId ?? '';
  return useQuery({
    queryKey: ['reports', branch, 'sheet', path],
    queryFn: () => api.get<ReportSheetDto>(path),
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
export const downloadDetailedReport = (kind: DetailedReportKind, filter: DetailedFilter, format: Exclude<ReportFormat, 'json' | 'sheet'>) =>
  downloadFile(`/api/v1/reports/detailed/${kind}?${toQueryString({ ...filter, format })}`, `${kind}-${filter.from}-${filter.to}.${format}`);
