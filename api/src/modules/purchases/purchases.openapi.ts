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
const manage = [PERMISSIONS.PURCHASES_MANAGE] as const;

documentRoute({
  method: 'get',
  path: '/api/v1/purchases/incoming',
  tag: 'Purchases',
  summary: 'RRA incoming purchases of the active branch',
  description: 'Sales other VSDC taxpayers made to the company TIN for this branch, newest first, filterable by status.',
  access: PURCHASE_READ_PERMISSIONS,
  branchScoped: true,
  query: z.object({ status: z.enum(['NEW', 'ACCEPTED', 'REJECTED']).optional(), page: z.number().optional(), pageSize: z.number().optional() }),
  responses: { 200: { description: 'Page of incoming purchases', schema: z.object({ data: z.array(rowSchema), page: z.number(), pageSize: z.number(), total: z.number() }) } },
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
