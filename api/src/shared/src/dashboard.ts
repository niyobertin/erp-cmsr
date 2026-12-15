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

/* ---------- CMSR-79: management overview of one branch on one day ---------- */
export const overviewQuerySchema = z.object({
  /** A Kigali calendar day; default today. */
  date: isoDate.optional(),
  /** Another branch the caller is assigned to; default the active branch. */
  branchId: z.string().uuid().optional(),
});
export type OverviewQuery = z.output<typeof overviewQuerySchema>;

export type AttentionItem = {
  code:
    | 'VSDC_BLOCKED'
    | 'VSDC_DEGRADED'
    | 'OFFLINE_WARNING'
    | 'OUTBOX_DEAD'
    | 'OUTBOX_PENDING'
    | 'LOW_STOCK'
    | 'OUT_OF_STOCK'
    | 'EXPIRING'
    | 'MISSING_Z'
    | 'RECEIVABLES_OVERDUE'
    | 'PAYABLES_DUE';
  severity: 'critical' | 'warning';
  count: number;
  /** RWF, for the money items. */
  amount?: string;
  /** The back-office page that deals with it. */
  link: string;
};

export type OverviewDto = {
  branchId: string;
  date: string;
  generatedAt: string;
  /** Net sales (NS − NR, VAT included) of the day, yesterday and the same weekday last week. */
  sales: { today: string; yesterday: string; lastWeek: string; changeVsYesterdayPct: string | null; changeVsLastWeekPct: string | null };
  /** Signed receipts of the day by label. */
  receipts: { NS: number; NR: number; CS: number; CR: number; PS: number; TS: number; TR: number };
  /** NS total ÷ number of NS receipts; null with no sale. */
  averageBasket: string | null;
  /** Excluding VAT, net of refunds: the margin report of the day. */
  margin: { netSales: string; cogs: string; margin: string; marginPct: string | null };
  salesByHour: { hour: number; amount: string }[];
  paymentsByMethod: { methodCd: string; sales: string; refunds: string; net: string }[];
  vatByLabel: { label: string; taxable: string; tax: string }[];
  topItems: { itemId: string | null; itemCd: string | null; name: string; qty: string; amount: string; margin: string }[];
  stock: { lowStock: number; outOfStock: number; expiringSoon: number };
  vsdc: { status: 'OK' | 'DEGRADED' | 'BLOCKED'; lastOkAt: string | null; hoursSinceRraContact: number | null; offlineWarning: boolean; salesBlockedReason: string | null } | null;
  outbox: { pending: number; failed: number; dead: number };
  lastZ: { reportNo: number; at: string } | null;
  missingZ: boolean;
  receivablesDue: { count: number; amount: string; overdueAmount: string };
  payablesDue: { count: number; amount: string };
  attention: AttentionItem[];
};
