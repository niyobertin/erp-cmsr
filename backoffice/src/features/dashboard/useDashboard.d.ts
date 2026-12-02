import { type DashboardSummaryDto } from '@cmsr/shared';
/** Dashboard figures for the active branch (the API scopes them with x-branch-id). */
export declare function useDashboardSummary(branchId: string | null, enabled: boolean): import("@tanstack/react-query").UseQueryResult<DashboardSummaryDto, Error>;
/** "12450000.40" -> "RWF 12,450,000". Whole francs (RWF has no coins below 1), rounded half up with decimal.js. */
export declare function formatRwf(amount: string): string;
export type ChartBucket = {
    label: string;
    sales: number;
    purchases: number;
};
/**
 * Groups the daily points into about `target` buckets (e.g. 30 days -> 10 buckets of 3 days) so the
 * chart shows the trend rather than day-to-day noise. Each bucket is labelled with its first day.
 * The sums are only used to draw the lines.
 */
export declare function bucketPerformance(points: DashboardSummaryDto['performance'], target?: number): (ChartBucket & {
    date: string;
})[];
