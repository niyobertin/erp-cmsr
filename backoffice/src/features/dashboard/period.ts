import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';

export const DASHBOARD_PERIODS = ['day', 'week', 'month', 'custom'] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export type DateRange = { from: string; to: string };

/** Monday of the week of a yyyy-MM-dd day (weeks start on Monday in Rwanda). */
function mondayOf(isoDate: string): string {
  const weekday = new Date(`${isoDate}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDaysIso(isoDate, weekday === 0 ? -6 : 1 - weekday);
}

/**
 * Kigali calendar range for a dashboard period, both days inclusive and ending today:
 * day = today, week = Monday → today, month = the 1st → today, custom = the given range.
 * Returns null for a custom range that is incomplete or inverted.
 */
export function rangeFor(period: DashboardPeriod, today = toKigaliIsoDate(), custom?: Partial<DateRange>): DateRange | null {
  if (period === 'day') return { from: today, to: today };
  if (period === 'week') return { from: mondayOf(today), to: today };
  if (period === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (!custom?.from || !custom.to || custom.from > custom.to) return null;
  return { from: custom.from, to: custom.to };
}
