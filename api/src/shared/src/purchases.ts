import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Purchases: buyers and stock keepers manage them; the Auditor reads them. */
export const PURCHASE_READ_PERMISSIONS = [PERMISSIONS.PURCHASES_MANAGE, PERMISSIONS.AUDIT_VIEW] as const;

export const INCOMING_PURCHASE_STATUSES = ['NEW', 'ACCEPTED', 'REJECTED'] as const;
export type IncomingPurchaseStatus = (typeof INCOMING_PURCHASE_STATUSES)[number];

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** GET /purchases/incoming (CMSR-62). */
export const listIncomingPurchasesQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(INCOMING_PURCHASE_STATUSES).optional()),
  /** Sales date of the supplier's invoice, Kigali days, inclusive. */
  from: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd').optional()),
  to: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd').optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListIncomingPurchasesQuery = z.output<typeof listIncomingPurchasesQuerySchema>;

/**
 * POST /purchases/incoming/:id/accept. Lines map the supplier's items to ours; a line already mapped
 * for this supplier (CMSR-41) may be left out.
 */
export const acceptIncomingPurchaseSchema = z
  .object({
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    /** A supplier refund (rcptTyCd R) only: the purchase the goods are returned from. */
    originalPurchaseId: z.preprocess(blank, z.string().uuid('Choose the original purchase').optional()),
    lines: z
      .array(z.object({ itemSeq: z.number().int().positive(), itemId: z.string().uuid('Choose one of your items') }).strict())
      .max(500)
      .default([]),
  })
  .strict();
export type AcceptIncomingPurchaseInput = z.input<typeof acceptIncomingPurchaseSchema>;
export type AcceptIncomingPurchase = z.output<typeof acceptIncomingPurchaseSchema>;

/** POST /purchases/incoming/:id/reject. */
export const rejectIncomingPurchaseSchema = z
  .object({ reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(400) })
  .strict();
export type RejectIncomingPurchase = z.output<typeof rejectIncomingPurchaseSchema>;

export type IncomingPurchaseRowDto = {
  id: string;
  spplrTin: string;
  spplrNm: string | null;
  spplrBhfId: string;
  spplrInvcNo: number;
  /** The supplier refunded us (rcptTyCd R): accepting takes the goods out of stock. */
  isRefund: boolean;
  salesDate: string | null;
  itemCount: number;
  totAmt: string;
  totTaxAmt: string;
  status: IncomingPurchaseStatus;
  receivedAt: string;
  decidedAt: string | null;
  reason: string | null;
  purchaseId: string | null;
  purchaseInvcNo: number | null;
};

export type IncomingPurchaseLineDto = {
  itemSeq: number;
  itemCd: string;
  itemClsCd: string | null;
  itemNm: string;
  qty: string;
  unitPrice: string;
  taxTyCd: string;
  taxableAmt: string;
  taxAmt: string;
  totAmt: string;
  /** Our item: the mapping stored for this supplier, or the one chosen at acceptance. */
  mappedItem: { id: string; itemCd: string; name: string } | null;
};

export type IncomingPurchaseDetailDto = IncomingPurchaseRowDto & {
  supplierId: string | null;
  /** The purchase code the supplier's sale carried (prcOrdCd), when RRA sent one. */
  purchaseCode: string | null;
  lines: IncomingPurchaseLineDto[];
  /** Refunds only: this supplier's approved purchases the refund can be booked against. */
  originalCandidates: { id: string; purchaseNo: string; spplrInvcNo: number | null; purchaseDate: string; totalAmount: string }[];
};

export type IncomingPurchaseListDto = { data: IncomingPurchaseRowDto[]; page: number; pageSize: number; total: number };

/** unreadable: rows RRA sent that could not be read; while there are any, the request date does not move. */
export type IncomingPurchaseSyncDto = { resultCd: string; message: string; received: number; duplicates: number; unreadable: number; lastReqDt: string };

/* ---------- Manual purchases and returns (CMSR-63) ---------- */

const qty = z.coerce.number({ invalid_type_error: 'Enter a quantity' }).positive('Quantity must be more than 0').max(9_999_999_999);
const price = z.coerce.number({ invalid_type_error: 'Enter a price' }).nonnegative('Price cannot be negative').max(99_999_999_999.99);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-10');

/** POST /purchases: a purchase from a supplier without EBM (registration type M). Prices are VAT-inclusive. */
export const createPurchaseSchema = z
  .object({
    supplierId: z.string({ required_error: 'Choose the supplier' }).uuid('Choose the supplier'),
    purchaseDate: isoDate,
    paymentTypeCd: z.string().regex(/^\d{2}$/, 'Choose the payment method'),
    supplierInvoiceNo: z.preprocess(blank, z.coerce.number().int().safe().positive().optional()),
    purchaseCode: z.preprocess(blank, z.string().trim().regex(/^[A-Za-z0-9]{1,6}$/, 'At most 6 letters or digits').optional()),
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    remark: z.preprocess(blank, z.string().trim().max(400).optional()),
    lines: z
      .array(
        z
          .object({
            itemId: z.string().uuid('Choose an item'),
            qty,
            unitPrice: price,
            discountRate: z.coerce.number().min(0).max(100).default(0),
            expiryDate: z.preprocess(blank, isoDate.optional()),
          })
          .strict(),
      )
      .min(1, 'Add at least one item')
      .max(500),
  })
  .strict();
export type CreatePurchaseInput = z.input<typeof createPurchaseSchema>;
export type CreatePurchase = z.output<typeof createPurchaseSchema>;

/** POST /purchases/:id/return: goods sent back to the supplier (rcptTyCd R, stock out 12). */
export const purchaseReturnSchema = z
  .object({
    reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(400),
    lines: z.array(z.object({ itemSeq: z.number().int().positive(), qty }).strict()).min(1, 'Return at least one line').max(500),
  })
  .strict();
export type PurchaseReturnInput = z.input<typeof purchaseReturnSchema>;
export type PurchaseReturn = z.output<typeof purchaseReturnSchema>;

export const PURCHASE_KINDS = ['purchase', 'return'] as const;
export const listPurchasesQuerySchema = z.object({
  kind: z.preprocess(blank, z.enum(PURCHASE_KINDS).optional()),
  q: z.preprocess(blank, z.string().trim().max(60).optional()),
  /** Purchase date, Kigali days, inclusive. */
  from: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd').optional()),
  to: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd').optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListPurchasesQuery = z.output<typeof listPurchasesQuerySchema>;

export type PurchaseRowDto = {
  id: string;
  invcNo: number | null;
  receiptTypeCd: 'P' | 'R';
  registrationType: 'A' | 'M';
  status: 'WAITING' | 'APPROVED' | 'CANCEL_REQUESTED' | 'CANCELLED' | 'REFUNDED';
  supplierId: string | null;
  supplierName: string;
  spplrTin: string | null;
  spplrInvcNo: number | null;
  purchaseDate: string;
  totalAmount: string;
  totTaxAmt: string;
  syncStatus: 'PENDING' | 'SENT' | 'FAILED';
  syncError: string | null;
  orgInvcNo: number;
  originalPurchaseId: string | null;
};

export type PurchaseLineDto = {
  itemSeq: number;
  itemId: string | null;
  itemCd: string | null;
  itemName: string;
  qty: string;
  unitPrice: string;
  discountRate: string;
  taxTyCd: string;
  taxableAmt: string;
  taxAmt: string;
  totalAmt: string;
  /** Purchases only: quantity that can still be returned. */
  returnableQty: string | null;
};

export type PurchaseDetailDto = PurchaseRowDto & { paymentTypeCd: string; purchaseCode: string | null; remark: string | null; lines: PurchaseLineDto[] };
export type PurchaseListDto = { data: PurchaseRowDto[]; page: number; pageSize: number; total: number };
