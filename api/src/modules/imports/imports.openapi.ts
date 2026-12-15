import { IMPORT_READ_PERMISSIONS, IMPORT_STATUS_CODES, IMPORT_WRITE_PERMISSIONS, approveImportSchema, cancelImportSchema, listImportsQuerySchema, mapImportSchema, syncImportsSchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Imports';
const importItem = registry.register(
  'ImportItem',
  z.object({
    id: z.string().uuid(),
    taskCd: z.string(),
    declarationDate: z.string().openapi({ example: '2026-11-20' }),
    itemSeq: z.number().int(),
    declarationNo: z.string().openapi({ example: 'C3460-2026-SYNT' }),
    hsCode: z.string(),
    itemName: z.string(),
    originCountry: z.string().nullable(),
    exportCountry: z.string().nullable(),
    pkg: z.string().nullable(),
    pkgUnitCd: z.string().nullable(),
    qty: z.string(),
    qtyUnitCd: z.string().nullable(),
    totalWeight: z.string().nullable(),
    netWeight: z.string().nullable(),
    supplierName: z.string().nullable(),
    agentName: z.string().nullable(),
    fcurAmount: z.string().nullable(),
    fcurCode: z.string().nullable(),
    fcurRate: z.string().nullable(),
    rwfValue: z.string().nullable().openapi({ description: 'fcurAmount × fcurRate (2 decimals)', example: '3250000.00' }),
    statusCd: z.enum(IMPORT_STATUS_CODES).openapi({ description: 'RRA code class 26: 1 unsent, 2 waiting, 3 approved, 4 cancelled' }),
    statusLabel: z.string(),
    mappedItemId: z.string().uuid().nullable(),
    landedCost: z.string().nullable().openapi({ description: 'Total landed cost of the line in RWF' }),
    warehouseId: z.string().uuid().nullable(),
    unitConversion: z.string().nullable().openapi({ description: 'Our quantity per declared unit' }),
    remark: z.string().nullable(),
    syncStatus: z.enum(['PENDING', 'SENT', 'FAILED']).nullable().openapi({ description: 'Whether RRA has received the approval / cancellation' }),
    syncError: z.string().nullable(),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/imports',
  tag,
  summary: 'Import declarations of the active branch',
  description: 'One row per declared item, newest declaration first, with status and RWF value.',
  access: IMPORT_READ_PERMISSIONS,
  query: listImportsQuerySchema,
  responses: { 200: { description: 'Page of import items', schema: z.object({ data: z.array(importItem), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/imports/sync-state',
  tag,
  summary: 'Where the pull of import declarations from RRA stands',
  description: 'The last request date RRA was asked from (yyyyMMddHHmmss; 20180101000000 before the first pull), when the last successful pull ran, and what RRA answered. Printed on the imports report.',
  access: IMPORT_READ_PERMISSIONS,
  branchScoped: true,
  responses: { 200: { description: 'Pull status', schema: z.object({ lastReqDt: z.string(), lastSyncAt: z.string().datetime().nullable(), lastResultCd: z.string().nullable(), lastResultMsg: z.string().nullable() }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/imports/:id',
  tag,
  summary: 'One import declaration item',
  access: IMPORT_READ_PERMISSIONS,
  params: z.object({ id: z.string().uuid() }),
  responses: { 200: { description: 'Import item', schema: importItem }, 404: { description: 'IMPORT_NOT_FOUND' } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/rra/sync/imports',
  tag,
  summary: 'Pull import declarations from RRA now',
  description:
    'Calls /imports/selectImportItems for the branch. Without lastReqDt the saved date of the last successful sync is used. A manual lastReqDt must be later than the last successful one (422 REQUEST_DATE_TOO_OLD). A status 3 or 4 set locally is never overwritten. Audited as UPDATE SyncState.',
  access: IMPORT_WRITE_PERMISSIONS,
  body: registry.register('SyncImportsRequest', syncImportsSchema),
  responses: {
    200: { description: 'Sync result', schema: z.object({ resultCd: z.string(), message: z.string(), received: z.number(), updated: z.number(), lastReqDt: z.string() }) },
    422: { description: 'REQUEST_DATE_TOO_OLD' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
    503: { description: 'VSDC_UNAVAILABLE' },
  },
});

const idParams = z.object({ id: z.string().uuid() });

documentRoute({
  method: 'post',
  path: '/api/v1/imports/:id/map',
  tag,
  summary: 'Map a declaration line to an item with its landed cost',
  description:
    'Only a declaration that is still unsent or waiting (1 or 2). landedCost is the total RWF of the line. When the declared unit differs from the item\'s unit, conversionFactor (our quantity per declared unit) is required (422 UNIT_CONVERSION_REQUIRED).',
  access: IMPORT_WRITE_PERMISSIONS,
  params: idParams,
  body: registry.register('MapImportRequest', mapImportSchema),
  responses: {
    200: { description: 'Mapped declaration', schema: importItem },
    404: { description: 'IMPORT_NOT_FOUND, ITEM_NOT_FOUND or WAREHOUSE_NOT_FOUND' },
    409: { description: 'IMPORT_ALREADY_DECIDED' },
    422: { description: 'UNIT_CONVERSION_REQUIRED, ITEM_INACTIVE or ITEM_NOT_STOCKED' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/imports/:id/approve',
  tag,
  summary: 'Approve a mapped declaration (stock in, status 3 to RRA)',
  description:
    'One transaction: status 3, then the outbox gets /imports/updateImportItems (status 3 with the item codes) followed by the stock movement 01 (Incoming - Import) at landed cost / our quantity, which moves the weighted average, then saveStockItems and saveStockMaster. Journal posting arrives with CMSR-71.',
  access: IMPORT_WRITE_PERMISSIONS,
  params: idParams,
  body: registry.register('ApproveImportRequest', approveImportSchema),
  responses: {
    200: { description: 'Approved declaration', schema: importItem },
    404: { description: 'IMPORT_NOT_FOUND' },
    409: { description: 'IMPORT_ALREADY_DECIDED' },
    422: { description: 'IMPORT_NOT_MAPPED' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/imports/:id/cancel',
  tag,
  summary: 'Cancel a declaration (status 4 to RRA, no stock)',
  access: IMPORT_WRITE_PERMISSIONS,
  params: idParams,
  body: registry.register('CancelImportRequest', cancelImportSchema),
  responses: {
    200: { description: 'Cancelled declaration', schema: importItem },
    404: { description: 'IMPORT_NOT_FOUND' },
    409: { description: 'IMPORT_ALREADY_DECIDED' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});
