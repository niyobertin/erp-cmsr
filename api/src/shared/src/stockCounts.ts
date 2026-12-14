import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Stock counts, batches / expiry and closing stock by date (CMSR-47). */
export const STOCK_COUNT_WRITE_PERMISSIONS = [PERMISSIONS.STOCK_ADJUST] as const;
export const STOCK_COUNT_READ_PERMISSIONS = [
  PERMISSIONS.STOCK_ADJUST,
  PERMISSIONS.STOCK_TRANSFER,
  PERMISSIONS.ITEMS_MANAGE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

export const STOCK_COUNT_STATUSES = ['OPEN', 'POSTED'] as const;
export type StockCountStatus = (typeof STOCK_COUNT_STATUSES)[number];

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
/** A quantity of 0 or more with at most 3 decimals (a count may find nothing on the shelf). */
export const countedQtySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string({ required_error: 'Enter the counted quantity' }).regex(/^\d{1,10}(\.\d{1,3})?$/, 'Quantity: a number with at most 3 decimals'));
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31');

/** POST /stock/counts — opens a count of one warehouse; the system quantities are snapshotted now. */
export const createStockCountSchema = z
  .object({
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    note: z.preprocess(blank, z.string().trim().max(400).optional()),
  })
  .strict();
export type CreateStockCountInput = z.input<typeof createStockCountSchema>;
export type CreateStockCount = z.output<typeof createStockCountSchema>;

/** PUT /stock/counts/:id/lines — the counted quantity per item (an item not yet on the count is added). */
export const saveStockCountLinesSchema = z
  .object({
    lines: z
      .array(z.object({ itemId: z.string().uuid('Choose an item'), countedQty: countedQtySchema }).strict())
      .min(1, 'Count at least one item')
      .max(500, 'At most 500 lines at a time'),
  })
  .strict();
export type SaveStockCountLinesInput = z.input<typeof saveStockCountLinesSchema>;
export type SaveStockCountLines = z.output<typeof saveStockCountLinesSchema>;

export const listStockCountsQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(STOCK_COUNT_STATUSES).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListStockCountsQuery = z.output<typeof listStockCountsQuerySchema>;

export const stockCountLinesQuerySchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  countedOnly: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
});
export type StockCountLinesQuery = z.output<typeof stockCountLinesQuerySchema>;

export type StockCountLineDto = {
  itemId: string;
  itemCd: string;
  itemName: string;
  barcode: string | null;
  /** Balance when the count was opened. */
  systemQty: string;
  countedQty: string | null;
  /** What the ledger holds now (OPEN) or held when posted (POSTED): the snapshot plus movements since. */
  expectedQty: string;
  /** countedQty − expectedQty; null while the item is not counted. */
  difference: string | null;
  unitCost: string;
  /** difference × unitCost. */
  varianceValue: string | null;
};

export type StockCountDto = {
  id: string;
  countNo: number;
  status: StockCountStatus;
  warehouseId: string;
  warehouseName: string;
  note: string | null;
  snapshotAt: string;
  createdBy: string;
  createdAt: string;
  postedBy: string | null;
  postedAt: string | null;
  lineCount: number;
  countedCount: number;
  /** Σ difference × unitCost over the counted lines. */
  varianceValue: string;
  /** sarNo of the adjustment movements (06 more, 16 less) once posted. */
  sarNos: number[];
};

export type StockCountDetailDto = StockCountDto & { lines: StockCountLineDto[] };

export const closingStockQuerySchema = z.object({
  date: isoDay,
  warehouseId: z.preprocess(blank, z.string().uuid().optional()),
});
export type ClosingStockQuery = z.output<typeof closingStockQuerySchema>;

export type ClosingStockRowDto = {
  itemId: string;
  itemCd: string;
  itemName: string;
  warehouseId: string;
  warehouseName: string;
  qty: string;
  avgCost: string;
  value: string;
};
export type ClosingStockDto = { date: string; totalValue: string; rows: ClosingStockRowDto[] };

export const listBatchesQuerySchema = z.object({
  itemId: z.preprocess(blank, z.string().uuid().optional()),
  warehouseId: z.preprocess(blank, z.string().uuid().optional()),
  expiringWithinDays: z.preprocess(blank, z.coerce.number().int().min(0).max(3650).optional()),
});
export type ListBatchesQuery = z.output<typeof listBatchesQuerySchema>;

export type StockBatchDto = {
  itemId: string;
  itemCd: string;
  itemName: string;
  warehouseId: string;
  warehouseName: string;
  batchNo: string;
  expiryDate: string | null;
  qty: string;
  /** Days until expiry (negative once expired); null without an expiry date. */
  daysLeft: number | null;
};

export const fefoQuerySchema = z.object({
  itemId: z.string({ required_error: 'itemId is required' }).uuid(),
  qty: z.preprocess(blank, z.string().regex(/^\d{1,10}(\.\d{1,3})?$/).optional()),
});
export type FefoQuery = z.output<typeof fefoQuerySchema>;
export type FefoSuggestionDto = {
  itemId: string;
  trackExpiry: boolean;
  /** Batches to take from, earliest expiry first, expired ones left out. */
  batches: { batchNo: string; expiryDate: string | null; qty: string; daysLeft: number | null }[];
};

export const lowStockQuerySchema = z.object({ warehouseId: z.preprocess(blank, z.string().uuid().optional()) });
export type LowStockRowDto = {
  itemId: string;
  itemCd: string;
  itemName: string;
  warehouseId: string;
  warehouseName: string;
  qty: string;
  safetyQty: string;
  /** safetyQty − qty. */
  shortBy: string;
};
