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
  lines: IncomingPurchaseLineDto[];
};

export type IncomingPurchaseListDto = { data: IncomingPurchaseRowDto[]; page: number; pageSize: number; total: number };

export type IncomingPurchaseSyncDto = { resultCd: string; message: string; received: number; duplicates: number; lastReqDt: string };
