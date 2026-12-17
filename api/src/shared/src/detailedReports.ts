import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Detailed sales, purchases, stock, items, imports and VAT reports with CSV / Excel / PDF export (CMSR-78, RRA #25, T26). */
export const DETAILED_REPORT_PERMISSIONS = [PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW] as const;

export const DETAILED_REPORT_KINDS = ['sales', 'purchases', 'stock', 'items', 'imports', 'vat'] as const;
export type DetailedReportKind = (typeof DETAILED_REPORT_KINDS)[number];
export const REPORT_FORMATS = ['json', 'csv', 'xls', 'pdf', 'sheet'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-01');

/** GET /reports/detailed/:kind. from/to are Kigali calendar days, inclusive (ignored by items). */
export const detailedReportQuerySchema = z
  .object({
    from: z.preprocess(blank, isoDate.optional()),
    to: z.preprocess(blank, isoDate.optional()),
    format: z.preprocess(blank, z.enum(REPORT_FORMATS).default('json')),
    /** sales: NORMAL (default) | COPY | TRAINING | PROFORMA */
    salesType: z.preprocess(blank, z.enum(['NORMAL', 'COPY', 'TRAINING', 'PROFORMA']).optional()),
    /** sales / purchases: customer or supplier name or TIN contains */
    q: z.preprocess(blank, z.string().trim().max(100).optional()),
    /** sales / purchases: payment type code (class 07) */
    paymentTypeCd: z.preprocess(blank, z.string().max(2).optional()),
    /** stock: one item; sarTyCd: one movement type */
    itemId: z.preprocess(blank, z.string().uuid().optional()),
    sarTyCd: z.preprocess(blank, z.string().regex(/^\d{2}$/).optional()),
    /** items: one category; active=true|false */
    categoryId: z.preprocess(blank, z.string().uuid().optional()),
    active: z.preprocess(blank, z.enum(['true', 'false']).optional()),
    /** imports: RRA import status code (1 waiting, 2 unmapped, 3 approved, 4 cancelled) */
    statusCd: z.preprocess(blank, z.string().regex(/^\d$/).optional()),
    /** vat: period size */
    groupBy: z.preprocess(blank, z.enum(['day', 'month']).default('month')),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'from must be on or before to', path: ['from'] });
export type DetailedReportQuery = z.output<typeof detailedReportQuerySchema>;

export type ReportColumn = { key: string; label: string; align: 'left' | 'right' };
export type ReportCell = string | number | null;
/** One shape for every detailed report: the screen, the CSV, the Excel sheet and the PDF all render this table. */
export type ReportTableDto = {
  kind: DetailedReportKind;
  title: string;
  from: string | null;
  to: string | null;
  columns: ReportColumn[];
  rows: Record<string, ReportCell>[];
  /** Same keys as the columns that are summed; null when nothing is totalled. */
  totals: Record<string, ReportCell> | null;
  /** True when the row limit cut the list: narrow the filters or export. */
  truncated: boolean;
};
