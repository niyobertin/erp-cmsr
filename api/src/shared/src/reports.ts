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

/* ---------- PLU report (CMSR-77, RRA #24, CIS 21, Test T21) ---------- */
export const pluGroupings = ['item', 'category'] as const;
export type PluGrouping = (typeof pluGroupings)[number];

/** GET /reports/plu: from/to are Kigali calendar days (inclusive); categoryId narrows to one category. */
export const pluQuerySchema = z
  .object({
    from: isoDate,
    to: isoDate,
    groupBy: z.preprocess(blankToUndefined, z.enum(pluGroupings).default('item')),
    categoryId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
    /** pdf downloads the report on the RRA template; sheet returns that template's cells, to show on screen. */
    format: z.preprocess(blankToUndefined, z.enum(['json', 'pdf', 'sheet']).default('json')),
  })
  .refine((q) => q.from <= q.to, { message: 'from must be on or before to', path: ['from'] });
export type PluQuery = z.output<typeof pluQuerySchema>;

export type PluRowDto = {
  /** itemId or categoryId; null for items without a category. */
  key: string | null;
  itemCd: string | null;
  name: string;
  categoryName: string | null;
  /** VAT-inclusive unit price the item was sold at in the interval; the average when it varied. Null by category. */
  unitPrice: string | null;
  priceVaries?: boolean;
  /** Tax type A–D and its rate in percent; null when grouped by category. */
  taxTyCd: string | null;
  taxRate: string | null;
  qtySold: string;
  qtyRefunded: string;
  /** qtySold − qtyRefunded */
  netQty: string;
  /** VAT-inclusive amount of the sales net of normal refunds. */
  amount: string;
  /** Stock in the branch's warehouses at the end of the interval; null for services. */
  remainingStock: string | null;
};
export type PluReportDto = {
  from: string;
  to: string;
  groupBy: PluGrouping;
  rows: PluRowDto[];
  totals: { qtySold: string; qtyRefunded: string; netQty: string; amount: string };
};
