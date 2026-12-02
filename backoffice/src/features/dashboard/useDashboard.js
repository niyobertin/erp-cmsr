import { useQuery } from '@tanstack/react-query';
import { Decimal } from '@cmsr/shared';
import { api } from '../../lib/api.js';
/** Dashboard figures for the active branch (the API scopes them with x-branch-id). */
export function useDashboardSummary(branchId, enabled) {
    return useQuery({
        queryKey: ['dashboard', 'summary', branchId],
        queryFn: () => api.get('/api/v1/dashboard/summary'),
        enabled: enabled && Boolean(branchId),
        refetchInterval: 60_000,
    });
}
/** "12450000.40" -> "RWF 12,450,000". Whole francs (RWF has no coins below 1), rounded half up with decimal.js. */
export function formatRwf(amount) {
    const whole = new Decimal(amount).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    const digits = whole
        .abs()
        .toFixed(0)
        .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${whole.isNegative() ? '-' : ''}RWF ${digits}`;
}
/**
 * Groups the daily points into about `target` buckets (e.g. 30 days -> 10 buckets of 3 days) so the
 * chart shows the trend rather than day-to-day noise. Each bucket is labelled with its first day.
 * The sums are only used to draw the lines.
 */
export function bucketPerformance(points, target = 10) {
    const size = Math.max(1, Math.ceil(points.length / target));
    const buckets = [];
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
//# sourceMappingURL=useDashboard.js.map