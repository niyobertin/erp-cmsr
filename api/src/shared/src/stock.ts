import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/**
 * Stock ledger (CMSR-43) and adjustments / processing (CMSR-44), shared by the API and the back office.
 * Every stock change is a StockMovement posted by StockLedgerService and reported to RRA through the
 * outbox: /stock/saveStockItems first, then /stockMaster/saveStockMaster per item (AGENTS §5.8).
 */

/** Who reads balances and movements (Inventory pages): stock, purchase and sales staff, reports, Auditor. */
export const STOCK_READ_PERMISSIONS = [
  PERMISSIONS.ITEMS_MANAGE,
  PERMISSIONS.STOCK_ADJUST,
  PERMISSIONS.STOCK_TRANSFER,
  PERMISSIONS.PURCHASES_MANAGE,
  PERMISSIONS.IMPORTS_MANAGE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

/** Adjustments, discarding and processing. */
export const STOCK_ADJUST_PERMISSIONS = [PERMISSIONS.STOCK_ADJUST] as const;

export const STOCK_SOURCE_TYPES = ['SALE', 'REFUND', 'PURCHASE', 'IMPORT', 'ADJUSTMENT', 'TRANSFER', 'COUNT', 'PROCESSING'] as const;
export type StockSourceType = (typeof STOCK_SOURCE_TYPES)[number];

export const STOCK_SOURCE_LABELS: Record<StockSourceType, string> = {
  SALE: 'Sale',
  REFUND: 'Refund',
  PURCHASE: 'Purchase',
  IMPORT: 'Import',
  ADJUSTMENT: 'Adjustment',
  TRANSFER: 'Transfer',
  COUNT: 'Stock count',
  PROCESSING: 'Processing',
};

export const STOCK_REGISTRATION_TYPES = ['A', 'M'] as const;
export type StockRegistrationType = (typeof STOCK_REGISTRATION_TYPES)[number];

export type StockDirection = 'IN' | 'OUT';

/**
 * Direction of a stock in/out type (code class 12): 01–06 are incoming, 11–16 outgoing. Whether the
 * code is active is checked against the synced RRA list (CodesService.assertValid); null = neither range.
 */
export function stockDirection(sarTyCd: string): StockDirection | null {
  if (/^0[1-6]$/.test(sarTyCd)) return 'IN';
  if (/^1[1-6]$/.test(sarTyCd)) return 'OUT';
  return null;
}

/** sarTyCd values a stock keeper may post by hand (CMSR-44): 06 incoming adjustment, 16 outgoing adjustment, 15 discarding. */
export const ADJUSTMENT_SAR_TYPES = ['06', '16', '15'] as const;
export type AdjustmentSarType = (typeof ADJUSTMENT_SAR_TYPES)[number];

/** Processing (production from the BOM): components go out as 14, the finished item comes in as 05. */
export const PROCESSING_OUT_SAR_TYPE = '14';
export const PROCESSING_IN_SAR_TYPE = '05';

/**
 * Words shown for the stock in/out types this ERP posts by hand (adjustments, discarding, processing),
 * so stock keepers read "Outgoing – Adjustment" instead of the bare code. Other class 12 codes use
 * the name from the synced RRA list.
 */
export const STOCK_TYPE_LABELS: Readonly<Record<string, string>> = {
  '06': 'Incoming – Adjustment',
  '16': 'Outgoing – Adjustment',
  '15': 'Outgoing – Discarding',
  '05': 'Incoming – Processing',
  '14': 'Outgoing – Processing',
};

/** Minimum reason length for adjustments (audited). */
export const ADJUSTMENT_REASON_MIN = 5;

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

const booleanQuery = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => value === 'true');

const isoDate = z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-01').optional());

const page = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};

/** A positive quantity with at most 3 decimals, kept as a string (no floats). */
export const stockQtySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(
    z
      .string({ required_error: 'Enter a quantity' })
      .regex(/^\d{1,10}(\.\d{1,3})?$/, 'Quantity: a number with at most 3 decimals')
      .refine((value) => /[1-9]/.test(value), 'Quantity must be greater than 0'),
  );

/* ---------- Queries ---------- */

export const listStockBalancesQuerySchema = z.object({
  warehouseId: z.preprocess(blank, z.string().uuid().optional()),
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  lowOnly: booleanQuery,
  ...page,
});
export type ListStockBalancesQuery = z.output<typeof listStockBalancesQuerySchema>;

export const listStockMovementsQuerySchema = z.object({
  itemId: z.preprocess(blank, z.string().uuid().optional()),
  sarTyCd: z.preprocess(blank, z.string().regex(/^\d{2}$/, 'Use a stock in/out type such as 11').optional()),
  sourceType: z.preprocess(blank, z.enum(STOCK_SOURCE_TYPES).optional()),
  from: isoDate,
  to: isoDate,
  ...page,
});
export type ListStockMovementsQuery = z.output<typeof listStockMovementsQuerySchema>;

export const listStockAdjustmentsQuerySchema = z.object({
  type: z.preprocess(blank, z.enum(ADJUSTMENT_SAR_TYPES).optional()),
  from: isoDate,
  to: isoDate,
  ...page,
});
export type ListStockAdjustmentsQuery = z.output<typeof listStockAdjustmentsQuerySchema>;

/* ---------- Adjustments and processing (CMSR-44) ---------- */

export const adjustmentLineSchema = z
  .object({
    itemId: z.string({ required_error: 'Choose an item' }).uuid('Choose an item'),
    qty: stockQtySchema,
    /** Items tracked by expiry need these on stock-in adjustments (06); ignored on stock-out, which goes FEFO. */
    batchNo: z.preprocess(blank, z.string().trim().min(1).max(100).optional()),
    expiryDate: isoDate,
  })
  .strict();

/** POST /stock/adjustments. warehouseId defaults to the branch's default warehouse. */
export const createStockAdjustmentSchema = z
  .object({
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    sarTyCd: z.enum(ADJUSTMENT_SAR_TYPES, { errorMap: () => ({ message: 'Choose the adjustment type' }) }),
    reason: z
      .string({ required_error: 'Enter the reason' })
      .trim()
      .min(ADJUSTMENT_REASON_MIN, `The reason needs at least ${ADJUSTMENT_REASON_MIN} characters`)
      .max(400, 'At most 400 characters'),
    lines: z
      .array(adjustmentLineSchema)
      .min(1, 'Add at least one item')
      .max(100, 'At most 100 lines')
      .superRefine((lines, ctx) => {
        const seen = new Set<string>();
        lines.forEach((line, index) => {
          if (seen.has(line.itemId)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'itemId'], message: 'This item is listed twice' });
          seen.add(line.itemId);
        });
      }),
  })
  .strict();
export type CreateStockAdjustmentInput = z.input<typeof createStockAdjustmentSchema>;
export type CreateStockAdjustment = z.output<typeof createStockAdjustmentSchema>;

/** POST /stock/processing: produce `qty` units of a finished item from its bill of materials. */
export const createStockProcessingSchema = z
  .object({
    parentItemId: z.string({ required_error: 'Choose the finished item' }).uuid('Choose the finished item'),
    qty: stockQtySchema,
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    reason: z.preprocess(blank, z.string().trim().max(400, 'At most 400 characters').optional()),
  })
  .strict();
export type CreateStockProcessingInput = z.input<typeof createStockProcessingSchema>;
export type CreateStockProcessing = z.output<typeof createStockProcessingSchema>;

/* ---------- DTOs ---------- */

export type WarehouseDto = { id: string; branchId: string; name: string; isDefault: boolean; active: boolean };

export type StockBalanceDto = {
  itemId: string;
  itemCd: string;
  name: string;
  qtyUnitCd: string;
  pkgUnitCd: string;
  warehouseId: string;
  warehouseName: string;
  /** 3 decimals; may be negative only after a movement posted with allowNegative. */
  qty: string;
  safetyQty: string | null;
  /** qty ≤ safetyQty (items with a safety quantity only). */
  low: boolean;
  avgCost: string;
};

export type StockBalanceListDto = { data: StockBalanceDto[]; page: number; pageSize: number; total: number };

export type StockSyncStatus = 'PENDING' | 'SENT' | 'FAILED';

export type StockMovementDto = {
  id: string;
  sarNo: number;
  orgSarNo: number;
  sarTyCd: string;
  direction: StockDirection;
  registrationType: StockRegistrationType;
  occurredAt: string;
  sourceType: StockSourceType;
  sourceId: string | null;
  warehouseId: string;
  warehouseName: string;
  custTin: string | null;
  custNm: string | null;
  totTaxblAmt: string;
  totTaxAmt: string;
  totAmt: string;
  remark: string | null;
  syncStatus: StockSyncStatus;
  syncError: string | null;
  lineCount: number;
  createdAt: string;
};

export type StockMovementListDto = { data: StockMovementDto[]; page: number; pageSize: number; total: number };

export type StockMovementLineDto = {
  itemSeq: number;
  itemId: string;
  itemCd: string;
  name: string;
  qtyUnitCd: string;
  qty: string;
  unitPrice: string;
  taxTyCd: string;
  taxableAmt: string;
  taxAmt: string;
  totalAmt: string;
  batchId: string | null;
  expiryDate: string | null;
  balanceAfter: string;
};

/** The movement's VSDC messages, in sending order (saveStockItems, then saveStockMaster per item). */
export type StockMovementOutboxDto = {
  id: string;
  endpoint: string;
  status: string;
  dependsOn: string | null;
  lastResultCd: string | null;
  lastError: string | null;
  sentAt: string | null;
};

export type StockMovementDetailDto = StockMovementDto & {
  lines: StockMovementLineDto[];
  outbox: StockMovementOutboxDto[];
  adjustmentReason: string | null;
};

export type StockAdjustmentDto = {
  id: string;
  sarTyCd: AdjustmentSarType;
  reason: string;
  warehouseId: string;
  warehouseName: string;
  movementId: string;
  sarNo: number;
  totAmt: string;
  syncStatus: StockSyncStatus;
  createdById: string;
  createdByName: string | null;
  createdAt: string;
  lines: { itemId: string; itemCd: string; name: string; qty: string; balanceAfter: string }[];
};

export type StockAdjustmentListDto = { data: StockAdjustmentDto[]; page: number; pageSize: number; total: number };

export type StockProcessingResultDto = {
  processingId: string;
  /** BOM unit cost of the finished item (Σ component qty × cost), 2 decimals. */
  unitCost: string;
  consumed: StockMovementDetailDto;
  produced: StockMovementDetailDto;
};
