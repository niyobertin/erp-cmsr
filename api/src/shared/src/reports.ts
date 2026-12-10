import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Business reports: reports.all, and the Auditor through audit.view (read-only). */
export const REPORT_READ_PERMISSIONS = [PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-11-30');
const blankToUndefined = (value: unknown) => (value === '' ? undefined : value);

/** GET /reports/stock-valuation (CMSR-48). asOf is a Kigali calendar day; without it, the live balances. */
export const stockValuationQuerySchema = z.object({
  warehouseId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
  categoryId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
  asOf: z.preprocess(blankToUndefined, isoDate.optional()),
});
export type StockValuationQuery = z.output<typeof stockValuationQuerySchema>;

export type StockValuationRowDto = {
  itemId: string;
  itemCd: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  warehouseId: string;
  warehouseName: string;
  qty: string;
  avgCost: string;
  value: string;
};
export type StockValuationDto = {
  /** null = live balances. */
  asOf: string | null;
  rows: StockValuationRowDto[];
  totalValue: string;
};

export const marginGroupings = ['item', 'category'] as const;
export type MarginGrouping = (typeof marginGroupings)[number];

/** GET /reports/margin (CMSR-48): from/to are Kigali calendar days, both inclusive. */
export const marginQuerySchema = z
  .object({
    from: isoDate,
    to: isoDate,
    groupBy: z.preprocess(blankToUndefined, z.enum(marginGroupings).default('item')),
  })
  .refine((q) => q.from <= q.to, { message: 'from must be on or before to', path: ['from'] });
export type MarginQuery = z.output<typeof marginQuerySchema>;

export type MarginRowDto = {
  /** itemId or categoryId; null for items without a category. */
  key: string | null;
  label: string;
  itemCd: string | null;
  qty: string;
  /** Sales excluding VAT, net of refunds. */
  netSales: string;
  /** Cost of goods sold at weighted-average cost, net of returns. */
  cogs: string;
  margin: string;
  /** margin / netSales × 100, null when netSales is 0. */
  marginPct: string | null;
};
export type MarginReportDto = {
  from: string;
  to: string;
  groupBy: MarginGrouping;
  rows: MarginRowDto[];
  totals: { netSales: string; cogs: string; margin: string; marginPct: string | null };
};
