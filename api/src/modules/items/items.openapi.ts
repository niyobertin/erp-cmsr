import {
  PERMISSIONS,
  ITEM_MANAGE_PERMISSIONS,
  ITEM_READ_PERMISSIONS,
  ITEM_SYNC_STATUSES,
  ITEM_TAX_TYPES,
  PRODUCT_TYPES,
  createItemSchema,
  replaceComponentsSchema,
  itemLookupQuerySchema,
  listItemsQuerySchema,
  setItemActiveSchema,
  updateItemSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';
const manage = ITEM_MANAGE_PERMISSIONS;
const read = ITEM_READ_PERMISSIONS;

const tag = 'Items';
const money = (description?: string) =>
  z.string().openapi({ example: '1500.00', ...(description ? { description } : {}) });

const itemSchema = registry.register(
  'Item',
  z.object({
    id: z.string().uuid(),
    itemCd: z.string().openapi({
      example: 'RW2NTU0000001',
      description:
        'Generated: origin + type digit + packaging unit + quantity unit + 7-digit sequence. Never changes.',
    }),
    itemClsCd: z.string().openapi({ example: '5059690800' }),
    itemTyCd: z
      .enum(PRODUCT_TYPES)
      .openapi({ description: 'RAW_MATERIAL = 1, FINISHED_PRODUCT = 2, SERVICE = 3' }),
    name: z.string().openapi({ example: 'Mineral water 500ml' }),
    standardName: z.string().nullable(),
    categoryId: z.string().uuid().nullable(),
    originCountry: z.string().openapi({ example: 'RW' }),
    pkgUnitCd: z.string().openapi({ example: 'NT' }),
    qtyUnitCd: z.string().openapi({ example: 'U' }),
    taxTyCd: z.enum(ITEM_TAX_TYPES),
    barcode: z.string().nullable(),
    batchNo: z.string().nullable(),
    defaultPrice: money('VAT-inclusive (dftPrc)'),
    priceL1: money().nullable(),
    priceL2: money().nullable(),
    priceL3: money().nullable(),
    priceL4: money().nullable(),
    priceL5: money().nullable(),
    costPrice: money(),
    safetyQty: z.string().nullable(),
    trackExpiry: z.boolean(),
    insuranceApplicable: z.boolean().openapi({ description: 'isrcAplcbYn' }),
    active: z.boolean().openapi({ description: 'useYn' }),
    syncStatus: z
      .enum(ITEM_SYNC_STATUSES)
      .openapi({ description: 'RRA /items/saveItems status: PENDING (queued), SENT (resultCd 000), FAILED (DEAD in the outbox)' }),
    syncError: z.string().nullable().openapi({ description: 'Last VSDC error while syncStatus is FAILED' }),
    locked: z.boolean().openapi({
      description:
        'Sent to RRA or used in a document: product type, origin and units can no longer change',
    }),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
);

const params = z.object({ id: z.string().uuid().openapi({ description: 'Item id' }) });
const notFound = { description: 'ITEM_NOT_FOUND' };
const rraInvalid = {
  description:
    'Unknown or inactive RRA item class (ITEM_CLASS_INVALID) or code (RRA_CODE_INVALID, details.field)',
};

documentRoute({
  method: 'get',
  path: '/api/v1/items',
  tag,
  summary: 'List items',
  description:
    'Paginated. `q` matches name, itemCd or barcode; filters `categoryId`, `type` (product type) and `active`.',
  access: read,
  query: listItemsQuerySchema,
  responses: {
    200: {
      description: 'One page of items',
      schema: z.object({
        data: z.array(itemSchema),
        page: z.number().int(),
        pageSize: z.number().int(),
        total: z.number().int(),
      }),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/items/:id',
  tag,
  summary: 'Get an item',
  access: read,
  params,
  responses: { 200: { description: 'The item', schema: itemSchema }, 404: notFound },
});

documentRoute({
  method: 'get',
  path: '/api/v1/items/:id/stock',
  tag,
  summary: 'Stock of an item per branch',
  description: 'Ledger balance (CMSR-43) in each active branch the caller is assigned to, summed over its warehouses. Empty for services.',
  access: read,
  params,
  responses: {
    200: {
      description: 'Quantity per branch',
      schema: z.array(
        z.object({
          branchId: z.string().uuid(),
          branchName: z.string(),
          bhfId: z.string(),
          quantity: z.string(),
        }),
      ),
    },
    404: notFound,
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/items',
  tag,
  summary: 'Create an item',
  description:
    'The itemCd is generated in the same transaction from a per-company sequence per prefix (locked with SELECT … FOR UPDATE), so parallel creates never share a code. Audited as CREATE Item.',
  access: manage,
  body: registry.register('CreateItemRequest', createItemSchema),
  responses: {
    201: { description: 'Item created', schema: itemSchema },
    409: { description: 'BARCODE_TAKEN' },
    422: rraInvalid,
  },
});

documentRoute({
  method: 'put',
  path: '/api/v1/items/:id',
  tag,
  summary: 'Update an item',
  description:
    'Full update. itemCd is read-only. After the item was sent to RRA or used in a document, itemTyCd, originCountry, pkgUnitCd and qtyUnitCd cannot change. A change to an item RRA already holds sets syncStatus back to PENDING. Audited with before/after.',
  access: manage,
  params,
  body: registry.register('UpdateItemRequest', updateItemSchema),
  responses: {
    200: { description: 'Item updated', schema: itemSchema },
    404: notFound,
    409: { description: 'ITEM_CODE_READ_ONLY, ITEM_LOCKED (details.fields) or BARCODE_TAKEN' },
    422: rraInvalid,
  },
});

documentRoute({
  method: 'patch',
  path: '/api/v1/items/:id/active',
  tag,
  summary: 'Deactivate or reactivate an item',
  description: 'Items are never deleted (useYn = N instead). Audited.',
  access: manage,
  params,
  body: registry.register('SetItemActiveRequest', setItemActiveSchema),
  responses: { 200: { description: 'Item updated', schema: itemSchema }, 404: notFound },
});

documentRoute({
  method: 'post',
  path: '/api/v1/items/:id/resync',
  tag,
  summary: 'Send an item to RRA again',
  description:
    'Queues the current item for `/items/saveItems` in the outbox and sets syncStatus PENDING. Audited.',
  access: manage,
  params,
  responses: {
    200: { description: 'Item queued', schema: itemSchema },
    404: notFound,
    409: { description: 'ITEM_SYNC_QUEUED: a message of the item is still waiting' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/items/resync-failed',
  tag,
  summary: 'Send every failed item to RRA again',
  description:
    'Queues every FAILED item of the company that has no waiting message. Audited (one entry).',
  access: manage,
  responses: {
    200: {
      description: 'How many items were queued',
      schema: z.object({ queued: z.number().int(), skipped: z.number().int() }),
    },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/items/restore-from-rra',
  tag,
  summary: 'Restore the item catalogue from RRA',
  description:
    'Calls `/items/selectItems` with lastReqDt 20000101000000 and upserts by itemCd in one transaction. New items are created as SENT; items in sync take every RRA field; items with unsent local changes keep them, except the classification when RRA modified it (rraModYn = Y). The itemCd sequence of every prefix moves to at least the highest RRA number. Audited.',
  access: [PERMISSIONS.SETTINGS_MANAGE],
  responses: {
    200: {
      description: 'What the restore did',
      schema: registry.register(
        'RestoreItemsResult',
        z.object({
          created: z.number().int(),
          updated: z.number().int(),
          reclassified: z.number().int(),
          skipped: z.array(z.object({ itemCd: z.string().nullable(), reason: z.string() })),
        }),
      ),
    },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
    502: { description: 'VSDC result code other than 000/001 (details.rraResultCd)' },
    503: { description: 'VSDC_UNAVAILABLE' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/items/lookup',
  tag,
  summary: 'Find an item by barcode (POS scan)',
  description:
    'One probe on the unique (company, barcode) index. `priceGroup` (1–5) selects priceL{n} when it is set and > 0, else defaultPrice. With `customerId` the priceGroup of the customer is used instead (CMSR-38); an unknown customer answers 404. availableQty is the stock on hand in the active branch (x-branch-id), summed over its warehouses; null for services.',
  access: [PERMISSIONS.SALES_CREATE, PERMISSIONS.ITEMS_MANAGE],
  branchScoped: true,
  query: itemLookupQuerySchema,
  responses: {
    200: {
      description: 'The item and its price for this sale',
      schema: registry.register(
        'ItemLookup',
        z.object({
          item: itemSchema,
          price: money('VAT-inclusive unit price for this sale'),
          priceGroup: z.number().int().nullable().openapi({ description: 'Level used, null = defaultPrice' }),
          availableQty: z.string().nullable(),
        }),
      ),
    },
    404: { description: 'ITEM_NOT_FOUND, or CUSTOMER_NOT_FOUND for an unknown customerId' },
    422: { description: 'ITEM_INACTIVE' },
  },
});

const bomSchema = registry.register(
  'ItemBom',
  z.object({
    parentItemId: z.string().uuid(),
    components: z.array(
      z.object({
        componentItemId: z.string().uuid(),
        itemCd: z.string(),
        name: z.string(),
        qtyUnitCd: z.string(),
        active: z.boolean(),
        qty: z.string().openapi({ example: '0.250', description: 'Per 1 unit of the parent (3 decimals)' }),
        costPrice: money(),
        lineCost: money('qty × costPrice'),
      }),
    ),
    unitCost: money('Σ qty × component costPrice, rounded at the end'),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/items/:id/components',
  tag,
  summary: 'Bill of materials of an item',
  access: read,
  params,
  responses: { 200: { description: 'Components per 1 unit of the item', schema: bomSchema }, 404: notFound },
});

documentRoute({
  method: 'get',
  path: '/api/v1/items/:id/bom-cost',
  tag,
  summary: 'Unit cost of an item from its components',
  description: 'Σ component qty × component costPrice (decimal.js, ROUND_HALF_UP to 2 decimals at the end), with the lines.',
  access: read,
  params,
  responses: { 200: { description: 'Unit cost and lines', schema: bomSchema }, 404: notFound },
});

documentRoute({
  method: 'put',
  path: '/api/v1/items/:id/components',
  tag,
  summary: 'Replace the bill of materials',
  description:
    'Replaces the whole list in one transaction. Components must exist in the company, be active (unless already listed), not be services and not be the item itself; no component may lead back to the item through its own composition. Audited. With FEATURE_SEND_ITEM_COMPOSITION=true (off by default; payload not yet confirmed by RRA) the list is queued for `/items/saveItemComposition` after the item\'s saveItems.',
  access: manage,
  params,
  body: registry.register('ReplaceComponentsRequest', replaceComponentsSchema),
  responses: {
    200: { description: 'The saved composition', schema: bomSchema },
    404: notFound,
    409: { description: 'BOM_SELF_REFERENCE or BOM_CYCLE (details.path)' },
    422: { description: 'BOM_PARENT_SERVICE, BOM_COMPONENT_NOT_FOUND, BOM_COMPONENT_SERVICE or BOM_COMPONENT_INACTIVE (details.componentItemId)' },
  },
});
