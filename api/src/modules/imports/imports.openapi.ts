import { IMPORT_READ_PERMISSIONS, IMPORT_STATUS_CODES, IMPORT_WRITE_PERMISSIONS, listImportsQuerySchema, syncImportsSchema } from '@cmsr/shared';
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
    landedCost: z.string().nullable(),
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
