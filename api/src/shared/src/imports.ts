import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Import declarations inbox (CMSR-66). Reads also open to purchasing, reports and the Auditor. */
export const IMPORT_WRITE_PERMISSIONS = [PERMISSIONS.IMPORTS_MANAGE] as const;
export const IMPORT_READ_PERMISSIONS = [
  PERMISSIONS.IMPORTS_MANAGE,
  PERMISSIONS.PURCHASES_MANAGE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

/** RRA code class 26 (import item status). The labels follow the VSDC specification. */
export const IMPORT_STATUS_CODES = ['1', '2', '3', '4'] as const;
export type ImportStatusCd = (typeof IMPORT_STATUS_CODES)[number];
export const IMPORT_STATUS_LABELS: Record<ImportStatusCd, string> = {
  '1': 'Unsent',
  '2': 'Waiting',
  '3': 'Approved',
  '4': 'Cancelled',
};

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** A request date as yyyyMMddHHmmss (VSDC format) or yyyy-MM-dd (taken as the start of that day, Kigali time). */
export const requestDateSchema = z
  .string()
  .trim()
  .refine((value) => /^\d{14}$/.test(value) || /^\d{4}-\d{2}-\d{2}$/.test(value), 'Use yyyy-MM-dd or yyyyMMddHHmmss')
  .transform((value) => (value.length === 10 ? `${value.replaceAll('-', '')}000000` : value));

/** POST /rra/sync/imports — lastReqDt optional: without it the saved date of the last successful sync is used. */
export const syncImportsSchema = z.object({ lastReqDt: z.preprocess(blank, requestDateSchema.optional()) }).strict();
export type SyncImportsInput = z.output<typeof syncImportsSchema>;

export const listImportsQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(IMPORT_STATUS_CODES).optional()),
  from: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  to: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  q: z.preprocess(blank, z.string().trim().max(60).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListImportsQuery = z.output<typeof listImportsQuerySchema>;

const money = (message: string) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .refine((value) => /^\d{1,16}(\.\d{1,2})?$/.test(value), message)
    .refine((value) => Number(value) > 0, 'Must be greater than 0');

/** POST /imports/:id/map — which item the declaration line is, and what it cost landed (total RWF of the line). */
export const mapImportSchema = z
  .object({
    itemId: z.string({ required_error: 'Choose an item' }).uuid('Choose an item'),
    landedCost: money('Landed cost with up to 2 decimals'),
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    /** Our quantity per declared unit; required when the declared unit differs from the item's unit (e.g. KGM → bag). */
    conversionFactor: z.preprocess(
      blank,
      z.coerce.number().positive('Must be greater than 0').max(1_000_000).optional(),
    ),
  })
  .strict();
export type MapImportInput = z.output<typeof mapImportSchema>;

export const approveImportSchema = z.object({ remark: z.preprocess(blank, z.string().trim().max(200).optional()) }).strict();
export type ApproveImportInput = z.output<typeof approveImportSchema>;

export const cancelImportSchema = z
  .object({ remark: z.string({ required_error: 'Enter the reason' }).trim().min(3, 'Enter the reason (at least 3 characters)').max(200) })
  .strict();
export type CancelImportInput = z.output<typeof cancelImportSchema>;

export type ImportItemDto = {
  id: string;
  taskCd: string;
  /** Declaration date, yyyy-MM-dd. */
  declarationDate: string;
  itemSeq: number;
  declarationNo: string;
  hsCode: string;
  itemName: string;
  originCountry: string | null;
  exportCountry: string | null;
  pkg: string | null;
  pkgUnitCd: string | null;
  qty: string;
  qtyUnitCd: string | null;
  totalWeight: string | null;
  netWeight: string | null;
  supplierName: string | null;
  agentName: string | null;
  fcurAmount: string | null;
  fcurCode: string | null;
  fcurRate: string | null;
  /** Foreign amount × exchange rate, in RWF (2 decimals); null when either is missing. */
  rwfValue: string | null;
  statusCd: ImportStatusCd;
  statusLabel: string;
  mappedItemId: string | null;
  landedCost: string | null;
  warehouseId: string | null;
  /** Our quantity per declared unit (1 when the units match); null until mapped. */
  unitConversion: string | null;
  remark: string | null;
  /** Whether RRA has received the approval / cancellation; null until one was queued. */
  syncStatus: 'PENDING' | 'SENT' | 'FAILED' | null;
  syncError: string | null;
};

export type ImportListDto = { data: ImportItemDto[]; page: number; pageSize: number; total: number };

export type ImportSyncDto = {
  resultCd: string;
  message: string;
  received: number;
  updated: number;
  /** Rows RRA sent that could not be read; while there are any, the request date does not move. */
  unreadable: number;
  /** The request date saved after this sync (yyyyMMddHHmmss). */
  lastReqDt: string;
};
