import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-01');

/** GET /api/v1/dashboard/summary query. Dates are Kigali calendar days, both inclusive; default is this month. */
export const dashboardQuerySchema = z
  .object({ from: isoDate.optional(), to: isoDate.optional() })
  .refine((q) => (q.from === undefined) === (q.to === undefined), { message: 'Give both from and to, or neither', path: ['to'] })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must be on or before to', path: ['from'] });
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

/** Money is a string with 2 decimals (never a float). changePct is vs the previous period of the same length, null when that was 0. */
export type DashboardKpi = { amount: string; changePct: string | null };

export type DashboardTransactionType = 'SALE' | 'PURCHASE' | 'EXPENSE';

export type DashboardSummaryDto = {
  period: { from: string; to: string };
  kpis: { sales: DashboardKpi; purchases: DashboardKpi; grossProfit: DashboardKpi; expenses: DashboardKpi };
  /** One point per day of the period. */
  performance: { date: string; sales: string; purchases: string }[];
  cash: { total: string; cashOnHand: string; bank: string };
  inventory: { totalItems: number; lowStock: number; outOfStock: number; stockValue: string };
  recentTransactions: { id: string; type: DashboardTransactionType; reference: string; description: string; amount: string; at: string }[];
};
