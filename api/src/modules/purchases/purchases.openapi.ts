import { z } from 'zod';
import { PERMISSIONS, PURCHASE_READ_PERMISSIONS } from '@cmsr/shared';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const money = (example: string) => z.string().openapi({ example, description: 'RWF with 2 decimals (string)' });
const row = z.object({
  id: z.string().uuid(),
  spplrTin: z.string().openapi({ example: '999991111' }),
  spplrNm: z.string().nullable(),
  spplrBhfId: z.string().openapi({ example: '00' }),
  spplrInvcNo: z.number().int(),
  salesDate: z.string().nullable().openapi({ example: '20261201' }),
  itemCount: z.number().int(),
  totAmt: money('7000.00'),
  totTaxAmt: money('1067.80'),
  status: z.enum(['NEW', 'ACCEPTED', 'REJECTED']),
  receivedAt: z.string().datetime(),
  decidedAt: z.string().datetime().nullable(),
  reason: z.string().nullable(),
  purchaseId: z.string().uuid().nullable(),
  purchaseInvcNo: z.number().int().nullable(),
});
const rowSchema = registry.register('IncomingPurchase', row);
const detailSchema = registry.register(
  'IncomingPurchaseDetail',
  row.extend({
    supplierId: z.string().uuid().nullable(),
    lines: z.array(
      z.object({
        itemSeq: z.number().int(),
        itemCd: z.string(),
        itemClsCd: z.string().nullable(),
        itemNm: z.string(),
        qty: z.string(),
        unitPrice: money('3500.00'),
        taxTyCd: z.string(),
        taxableAmt: money('7000.00'),
        taxAmt: money('1067.80'),
        totAmt: money('7000.00'),
        mappedItem: z.object({ id: z.string().uuid(), itemCd: z.string(), name: z.string() }).nullable(),
      }),
    ),
  }),
);
const params = z.object({ id: z.string().uuid() });
const pullStatus = registry.register(
  'RraPullStatus',
  z.object({
    lastReqDt: z.string().openapi({ example: '20261215183000', description: 'The request date RRA was last asked from (yyyyMMddHHmmss); 20180101000000 before the first pull' }),
    lastSyncAt: z.string().datetime().nullable().openapi({ description: 'When the last successful pull ran; null = never pulled' }),
    lastResultCd: z.string().nullable(),
    lastResultMsg: z.string().nullable(),
  }),
);

const manage = [PERMISSIONS.PURCHASES_MANAGE] as const;

documentRoute({
  method: 'get',
  path: '/api/v1/purchases/incoming',
  tag: 'Purchases',
  summary: 'RRA incoming purchases of the active branch',
  description: 'Sales other VSDC taxpayers made to the company TIN for this branch, newest first, filterable by status.',
  access: PURCHASE_READ_PERMISSIONS,
  branchScoped: true,
  query: z.object({ status: z.enum(['NEW', 'ACCEPTED', 'REJECTED']).optional(), from: z.string().optional().openapi({ example: '2026-12-01' }), to: z.string().optional().openapi({ example: '2026-12-31' }), page: z.number().optional(), pageSize: z.number().optional() }),
  responses: { 200: { description: 'Page of incoming purchases', schema: z.object({ data: z.array(rowSchema), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/purchases/incoming/sync-state',
  tag: 'Purchases',
  summary: 'Where the pull of incoming purchases from RRA stands',
  description: 'The last request date RRA was asked from, when the last successful pull ran, and what RRA answered. Shown on the purchases screens and printed on the purchases report.',
  access: PURCHASE_READ_PERMISSIONS,
  branchScoped: true,
  responses: { 200: { description: 'Pull status', schema: pullStatus } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/purchases/incoming/sync',
  tag: 'Purchases',
  summary: 'Pull incoming purchases from RRA now',
  description: 'POST /trnsPurchase/selectTrnsPurchaseSales with the branch lastReqDt. Supplier invoices already received are ignored. The worker also runs it every 15 minutes.',
  access: manage,
  branchScoped: true,
  responses: {
    200: { description: 'Sync result', schema: z.object({ resultCd: z.string(), message: z.string(), received: z.number(), duplicates: z.number(), lastReqDt: z.string() }) },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
    503: { description: 'VSDC_UNAVAILABLE' },
  },
});
documentRoute({
  method: 'get',
  path: '/api/v1/purchases/incoming/:id',
  tag: 'Purchases',
  summary: 'One RRA incoming purchase with its lines and item mapping',
  access: PURCHASE_READ_PERMISSIONS,
  branchScoped: true,
  params,
  responses: { 200: { description: 'Incoming purchase', schema: detailSchema }, 404: { description: 'INCOMING_PURCHASE_NOT_FOUND' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/purchases/incoming/:id/accept',
  tag: 'Purchases',
  summary: 'Accept an RRA purchase: stock in, cost, savePurchases',
  description:
    'Maps every line to one of our items (lines already mapped for the supplier may be left out; new mappings are remembered), creates the APPROVED purchase with the next purchase number, queues savePurchases, posts stock in 02 at the cost excluding VAT (moving the weighted average) and queues saveStockItems + saveStockMaster.',
  access: manage,
  branchScoped: true,
  params,
  body: z.object({ warehouseId: z.string().uuid().optional(), lines: z.array(z.object({ itemSeq: z.number().int(), itemId: z.string().uuid() })).optional() }),
  responses: {
    200: { description: 'Accepted', schema: detailSchema },
    409: { description: 'INCOMING_PURCHASE_DECIDED' },
    422: { description: 'ITEM_MAPPING_REQUIRED (details.itemSeqs) or INCOMING_LINE_INVALID' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});
documentRoute({
  method: 'post',
  path: '/api/v1/purchases/incoming/:id/reject',
  tag: 'Purchases',
  summary: 'Reject an RRA purchase',
  description: 'Records a CANCELLED purchase (no stock) and queues savePurchases with pchsSttsCd 04. The status code for a refused purchase is to be confirmed with RRA.',
  access: manage,
  branchScoped: true,
  params,
  body: z.object({ reason: z.string() }),
  responses: { 200: { description: 'Rejected', schema: detailSchema }, 409: { description: 'INCOMING_PURCHASE_DECIDED' } },
});

const purchaseRow = z.object({
  id: z.string().uuid(),
  invcNo: z.number().int().nullable(),
  receiptTypeCd: z.enum(['P', 'R']),
  registrationType: z.enum(['A', 'M']),
  status: z.enum(['WAITING', 'APPROVED', 'CANCEL_REQUESTED', 'CANCELLED', 'REFUNDED']),
  supplierId: z.string().uuid().nullable(),
  supplierName: z.string(),
  spplrTin: z.string().nullable(),
  spplrInvcNo: z.number().int().nullable(),
  purchaseDate: z.string().openapi({ example: '2026-12-10' }),
  totalAmount: money('35000.00'),
  totTaxAmt: money('5338.98'),
  syncStatus: z.enum(['PENDING', 'SENT', 'FAILED']),
  syncError: z.string().nullable(),
  orgInvcNo: z.number().int(),
  originalPurchaseId: z.string().uuid().nullable(),
});
const purchaseRowSchema = registry.register('Purchase', purchaseRow);
const purchaseDetailSchema = registry.register(
  'PurchaseDetail',
  purchaseRow.extend({
    paymentTypeCd: z.string(),
    purchaseCode: z.string().nullable(),
    remark: z.string().nullable(),
    lines: z.array(
      z.object({
        itemSeq: z.number().int(),
        itemId: z.string().uuid().nullable(),
        itemCd: z.string().nullable(),
        itemName: z.string(),
        qty: z.string(),
        unitPrice: money('3500.00'),
        discountRate: z.string(),
        taxTyCd: z.string(),
        taxableAmt: money('35000.00'),
        taxAmt: money('5338.98'),
        totalAmt: money('35000.00'),
        returnableQty: z.string().nullable(),
      }),
    ),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/purchases',
  tag: 'Purchases',
  summary: 'Purchases and purchase returns of the active branch',
  description: 'Every numbered purchase document: manual and RRA purchases (rcptTyCd P) and returns (R), newest first.',
  access: PURCHASE_READ_PERMISSIONS,
  branchScoped: true,
  query: z.object({ kind: z.enum(['purchase', 'return']).optional(), q: z.string().optional(), from: z.string().optional().openapi({ example: '2026-12-01' }), to: z.string().optional().openapi({ example: '2026-12-31' }), page: z.number().optional(), pageSize: z.number().optional() }),
  responses: { 200: { description: 'Page of purchases', schema: z.object({ data: z.array(purchaseRowSchema), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/purchases',
  tag: 'Purchases',
  summary: 'Record a manual purchase (supplier without EBM)',
  description:
    'Send an Idempotency-Key header. regTyCd M. VAT-inclusive prices are taxed with each item\'s tax type by the tax engine. Creates the APPROVED purchase with the next purchase number, queues savePurchases, then posts stock in 02 at the cost excluding VAT (moving the weighted average) and queues saveStockItems + saveStockMaster.',
  access: manage,
  branchScoped: true,
  body: z.object({
    supplierId: z.string().uuid(),
    purchaseDate: z.string(),
    paymentTypeCd: z.string(),
    supplierInvoiceNo: z.number().int().optional(),
    purchaseCode: z.string().optional(),
    warehouseId: z.string().uuid().optional(),
    remark: z.string().optional(),
    lines: z.array(z.object({ itemId: z.string().uuid(), qty: z.number(), unitPrice: z.number(), discountRate: z.number().optional(), expiryDate: z.string().optional() })),
  }),
  responses: {
    201: { description: 'Purchase recorded', schema: purchaseDetailSchema },
    404: { description: 'SUPPLIER_NOT_FOUND or ITEM_NOT_FOUND' },
    422: { description: 'SUPPLIER_INACTIVE, ITEM_INACTIVE, PURCHASE_DATE_FUTURE, TAX_RATE_MISSING' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});
documentRoute({
  method: 'get',
  path: '/api/v1/purchases/:id',
  tag: 'Purchases',
  summary: 'One purchase or return with its lines (and what can still be returned)',
  access: PURCHASE_READ_PERMISSIONS,
  branchScoped: true,
  params,
  responses: { 200: { description: 'Purchase', schema: purchaseDetailSchema }, 404: { description: 'PURCHASE_NOT_FOUND' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/purchases/:id/return',
  tag: 'Purchases',
  summary: 'Return goods of a purchase to the supplier',
  description:
    'Send an Idempotency-Key header. A return document (rcptTyCd R, pchsSttsCd 05, orgInvcNo = the purchase number) with its own purchase number; stock out 12 at the current average. A line can never be returned beyond what was purchased minus earlier returns.',
  access: manage,
  branchScoped: true,
  params,
  body: z.object({ reason: z.string(), lines: z.array(z.object({ itemSeq: z.number().int(), qty: z.number() })) }),
  responses: {
    201: { description: 'Return recorded', schema: purchaseDetailSchema },
    422: { description: 'RETURN_EXCEEDS_PURCHASED, PURCHASE_NOT_RETURNABLE, RETURN_LINE_INVALID, INSUFFICIENT_STOCK' },
  },
});
