import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Decimal, type DashboardSummaryDto } from '@cmsr/shared';
import { api } from '../../lib/api.js';

/** Dashboard figures for the active branch (the API scopes them with x-branch-id). */
export function useDashboardSummary(branchId: string | null, enabled: boolean, range: { from: string; to: string }) {
  return useQuery({
    queryKey: ['dashboard', 'summary', branchId, range.from, range.to],
    queryFn: () =>
      api.get<DashboardSummaryDto>(`/api/v1/dashboard/summary?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`),
    placeholderData: keepPreviousData,
    enabled: enabled && Boolean(branchId),
    refetchInterval: 60_000,
  });
}

/** "12450000.40" -> "RWF 12,450,000". Whole francs (RWF has no coins below 1), rounded half up with decimal.js. */
export function formatRwf(amount: string): string {
  const whole = new Decimal(amount).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const digits = whole
    .abs()
    .toFixed(0)
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${whole.isNegative() ? '-' : ''}RWF ${digits}`;
}

export type ChartBucket = { label: string; sales: number; purchases: number };

/**
 * Groups the daily points into about `target` buckets (e.g. 30 days -> 10 buckets of 3 days) so the
 * chart shows the trend rather than day-to-day noise. Each bucket is labelled with its first day.
 * The sums are only used to draw the lines.
 */
export function bucketPerformance(
  points: DashboardSummaryDto['performance'],
  target = 10,
): (ChartBucket & { date: string })[] {
  const size = Math.max(1, Math.ceil(points.length / target));
  const buckets: (ChartBucket & { date: string })[] = [];
  for (let i = 0; i < points.length; i += size) {
    const group = points.slice(i, i + size);
    buckets.push({
      date: group[0]?.date ?? '',
      label: '',
      sales: group.reduce((sum, p) => sum.plus(p.sales), new Decimal(0)).toNumber(),
      purchases: group.reduce((sum, p) => sum.plus(p.purchases), new Decimal(0)).toNumber(),
    });
  }
  return buckets;
}
