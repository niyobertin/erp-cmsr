import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';
import { stockQtySchema } from './stock.js';

/** Inter-branch stock transfers (CMSR-46). Sending and receiving need stock.transfer. */
export const TRANSFER_WRITE_PERMISSIONS = [PERMISSIONS.STOCK_TRANSFER] as const;
export const TRANSFER_READ_PERMISSIONS = [
  PERMISSIONS.STOCK_TRANSFER,
  PERMISSIONS.STOCK_ADJUST,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

export const TRANSFER_STATUSES = ['SENT', 'RECEIVED', 'DISCREPANCY'] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];
export const TRANSFER_DIRECTIONS = ['in', 'out'] as const;

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const receivedQtySchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .pipe(z.string().regex(/^\d{1,10}(\.\d{1,3})?$/, 'Quantity: a number with at most 3 decimals'));

/** POST /stock/transfers — send stock from the active branch to another branch of the company. */
export const createTransferSchema = z
  .object({
    fromWarehouseId: z.preprocess(blank, z.string().uuid().optional()),
    toBranchId: z.string({ required_error: 'Choose the receiving branch' }).uuid('Choose the receiving branch'),
    note: z.preprocess(blank, z.string().trim().max(400).optional()),
    lines: z
      .array(z.object({ itemId: z.string().uuid('Choose an item'), qty: stockQtySchema }).strict())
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
export type CreateTransferInput = z.input<typeof createTransferSchema>;
export type CreateTransfer = z.output<typeof createTransferSchema>;

/** POST /stock/transfers/:id/receive — what actually arrived, line by line (0 up to the sent quantity). */
export const receiveTransferSchema = z
  .object({
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    lines: z.array(z.object({ itemId: z.string().uuid('Choose an item'), receivedQty: receivedQtySchema }).strict()).min(1).max(100),
  })
  .strict();
export type ReceiveTransferInput = z.input<typeof receiveTransferSchema>;
export type ReceiveTransfer = z.output<typeof receiveTransferSchema>;

export const listTransfersQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(TRANSFER_STATUSES).optional()),
  direction: z.preprocess(blank, z.enum(TRANSFER_DIRECTIONS).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListTransfersQuery = z.output<typeof listTransfersQuerySchema>;

export type StockTransferLineDto = {
  itemId: string;
  itemCd: string;
  itemName: string;
  sentQty: string;
  /** null until the receiving branch has confirmed. */
  receivedQty: string | null;
  /** sentQty − receivedQty once received (what was lost or is missing); null before. */
  difference: string | null;
  unitCost: string;
};

export type StockTransferDto = {
  id: string;
  status: TransferStatus;
  fromBranchId: string;
  fromBranchName: string;
  toBranchId: string;
  toBranchName: string;
  /** The sender's stock movement number (sarNo), the one RRA lists for the receiving branch. */
  sarNo: number;
  note: string | null;
  createdBy: string;
  createdAt: string;
  receivedBy: string | null;
  receivedAt: string | null;
  /** RRA lists the sender's movement for the receiving branch (seen by the worker). */
  seenOnRraAt: string | null;
  lines: StockTransferLineDto[];
  /** Any line received below what was sent. */
  hasDiscrepancy: boolean;
};

export type StockTransferListDto = { data: StockTransferDto[]; page: number; pageSize: number; total: number };

export type TransferDestinationDto = { id: string; bhfId: string; name: string };

export type TransferSyncDto = { resultCd: string; message: string; seen: number; lastReqDt: string };
