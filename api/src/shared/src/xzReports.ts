import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** X and Z daily reports (CMSR-76, RRA #20, CIS 18–20, Test T20). */
export const XZ_WRITE_PERMISSIONS = [PERMISSIONS.REPORTS_XZ] as const;
export const XZ_READ_PERMISSIONS = [PERMISSIONS.REPORTS_XZ, PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW] as const;

/** Amounts are RWF strings with 2 decimals; counts are integers. */
export type XZReportData = {
  tradeName: string;
  tin: string;
  reportType: 'X' | 'Z';
  /** Z only: the rptNo printed on the receipts of the period. */
  reportNo?: number;
  generatedAt: string;
  periodFrom: string;
  periodTo: string;
  cisDesignation: string;
  mrc: string;
  /** Normal sales (NS): total, per tax label (the label's VAT-inclusive total) and count. */
  nsTotal: string;
  nsTotalByGroup: Record<string, string>;
  nsCount: number;
  /** Normal refunds (NR). */
  nrTotal: string;
  nrCount: number;
  taxableByRate: { label: string; sales: string; refunds: string }[];
  taxByRate: { label: string; sales: string; refunds: string }[];
  /** Opening float of the cash shifts opened in the period. */
  openingDeposit: string;
  /** Quantity of items sold (normal sales). */
  itemsSold: string;
  /** Copies CS + CR. */
  copies: { count: number; amount: string };
  /** Training TS + TR. */
  training: { count: number; amount: string };
  /** Proforma PS. */
  proforma: { count: number; amount: string };
  /** methodName is missing on reports stored before it was kept. */
  paymentsByMethod: { methodCd: string; methodName?: string; sales: string; refunds: string }[];
  /**
   * VAT contained in the payments of each method (each receipt's VAT shared in proportion to its payments). Reports
   * made before this was kept do not have it.
   */
  taxByMethod?: { methodCd: string; sales: string; refunds: string }[];
  /** Copies and training receipts by label; older reports only have the combined counts above. */
  copiesBy?: { CS: number; CR: number };
  trainingBy?: { TS: number; TR: number };
  /** Line and invoice discounts given on normal sales. */
  discounts: string;
  /** Reductions other than discounts: none exist in this system (a cancelled sale never gets a receipt). */
  otherReductions: string;
  /** Normal sales started in the period that never got a VSDC signature (pending or failed). */
  incompleteSales: number;
};

export type XReportDto = { data: XZReportData; printedText: string };
export type ZReportDto = {
  id: string;
  reportNo: number;
  periodFrom: string;
  periodTo: string;
  createdAt: string;
  createdBy: string;
  data: XZReportData;
  printedText: string;
};

/** ?format=pdf on GET /reports/x and /reports/z/:no downloads the report on the RRA template. */
const day = z.preprocess((value) => (value === '' ? undefined : value), z.string().date('Use a date like 2026-12-01').optional());
const ordered = (q: { from?: string; to?: string }) => !q.from || !q.to || q.from <= q.to;
const orderError = { message: 'from must be on or before to', path: ['from'] };

/**
 * X report date filter (Kigali days, inclusive). Without dates the X report covers everything since the last Z.
 * With them it covers the receipts signed on those days, whether or not a Z has closed them.
 */
export const xReportQuerySchema = z
  .object({ format: z.enum(['json', 'pdf']).default('json'), from: day, to: day })
  .refine(ordered, orderError);
export type XReportQuery = z.output<typeof xReportQuerySchema>;

export const xzFormatQuerySchema = z.object({ format: z.enum(['json', 'pdf']).default('json') });

/** from/to keep the Z reports taken on those Kigali days. */
export const listZReportsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    from: day,
    to: day,
  })
  .refine(ordered, orderError);
export type ListZReportsQuery = z.output<typeof listZReportsQuerySchema>;
export type ZReportListDto = { data: ZReportDto[]; page: number; pageSize: number; total: number };
