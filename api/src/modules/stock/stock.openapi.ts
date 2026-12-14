import {
  STOCK_COUNT_READ_PERMISSIONS,
  STOCK_COUNT_STATUSES,
  STOCK_COUNT_WRITE_PERMISSIONS,
  closingStockQuerySchema,
  createStockCountSchema,
  listBatchesQuerySchema,
  listStockCountsQuerySchema,
  lowStockQuerySchema,
  saveStockCountLinesSchema,
  stockCountLinesQuerySchema,
  ADJUSTMENT_SAR_TYPES,
  TRANSFER_READ_PERMISSIONS,
  TRANSFER_STATUSES,
  TRANSFER_WRITE_PERMISSIONS,
  createTransferSchema,
  listTransfersQuerySchema,
  receiveTransferSchema,
  STOCK_ADJUST_PERMISSIONS,
  STOCK_READ_PERMISSIONS,
  STOCK_SOURCE_TYPES,
  createStockAdjustmentSchema,
  createStockProcessingSchema,
  listStockAdjustmentsQuerySchema,
  listStockBalancesQuerySchema,
  listStockMovementsQuerySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Stock';
const read = STOCK_READ_PERMISSIONS;
const adjust = STOCK_ADJUST_PERMISSIONS;
const money = (example = '35000.00') => z.string().openapi({ example, description: 'RWF, 2 decimals (string)' });
const qty = (example = '10.000') => z.string().openapi({ example, description: '3 decimals (string)' });
const syncStatus = z.enum(['PENDING', 'SENT', 'FAILED']).openapi({ description: 'RRA status of saveStockItems + saveStockMaster' });
const paged = <T extends z.ZodTypeAny>(item: T) => z.object({ data: z.array(item), page: z.number().int(), pageSize: z.number().int(), total: z.number().int() });

const warehouseSchema = registry.register(
  'Warehouse',
  z.object({ id: z.string().uuid(), branchId: z.string().uuid(), name: z.string().openapi({ example: 'Main warehouse' }), isDefault: z.boolean(), active: z.boolean() }),
);

const balanceSchema = registry.register(
  'StockBalance',
  z.object({
    itemId: z.string().uuid(),
    itemCd: z.string().openapi({ example: 'RW1NTXU0000001' }),
    name: z.string(),
    qtyUnitCd: z.string(),
    pkgUnitCd: z.string(),
    warehouseId: z.string().uuid(),
    warehouseName: z.string(),
    qty: qty(),
    safetyQty: z.string().nullable(),
    low: z.boolean().openapi({ description: 'qty ≤ safetyQty' }),
    avgCost: money('0.00'),
  }),
);

const movementSchema = registry.register(
  'StockMovement',
  z.object({
    id: z.string().uuid(),
    sarNo: z.number().int().openapi({ example: 2 }),
    orgSarNo: z.number().int(),
    sarTyCd: z.string().openapi({ example: '11', description: 'Code class 12: 01–06 in, 11–16 out' }),
    direction: z.enum(['IN', 'OUT']),
    registrationType: z.enum(['A', 'M']),
    occurredAt: z.string().datetime(),
    sourceType: z.enum(STOCK_SOURCE_TYPES),
    sourceId: z.string().nullable(),
    warehouseId: z.string().uuid(),
    warehouseName: z.string(),
    custTin: z.string().nullable(),
    custNm: z.string().nullable(),
    totTaxblAmt: money('70000.00'),
    totTaxAmt: money('10677.97'),
    totAmt: money('70000.00'),
    remark: z.string().nullable(),
    syncStatus,
    syncError: z.string().nullable(),
    lineCount: z.number().int(),
    createdAt: z.string().datetime(),
  }),
);

const movementDetailSchema = registry.register(
  'StockMovementDetail',
  movementSchema.extend({
    adjustmentReason: z.string().nullable(),
    lines: z.array(
      z.object({
        itemSeq: z.number().int(),
        itemId: z.string().uuid(),
        itemCd: z.string(),
        name: z.string(),
        qtyUnitCd: z.string(),
        qty: qty(),
        unitPrice: money('3500.00'),
        taxTyCd: z.string(),
        taxableAmt: money(),
        taxAmt: money('5338.98'),
        totalAmt: money(),
        batchId: z.string().nullable(),
        expiryDate: z.string().nullable(),
        balanceAfter: qty().openapi({ description: 'Balance after this line (sent as rsdQty)' }),
      }),
    ),
    outbox: z.array(
      z.object({
        id: z.string(),
        endpoint: z.string().openapi({ example: '/stock/saveStockItems' }),
        status: z.string(),
        dependsOn: z.string().nullable(),
        lastResultCd: z.string().nullable(),
        lastError: z.string().nullable(),
        sentAt: z.string().datetime().nullable(),
      }),
    ),
  }),
);

const adjustmentSchema = registry.register(
  'StockAdjustment',
  z.object({
    id: z.string().uuid(),
    sarTyCd: z.enum(ADJUSTMENT_SAR_TYPES),
    reason: z.string(),
    warehouseId: z.string().uuid(),
    warehouseName: z.string(),
    movementId: z.string().uuid(),
    sarNo: z.number().int(),
    totAmt: money(),
    syncStatus,
    createdById: z.string().uuid(),
    createdByName: z.string().nullable(),
    createdAt: z.string().datetime(),
    lines: z.array(z.object({ itemId: z.string().uuid(), itemCd: z.string(), name: z.string(), qty: qty(), balanceAfter: qty() })),
  }),
);

const deviceMissing = { description: 'DEVICE_NOT_INITIALIZED: the branch has no initialized VSDC device to report the movement' };
const stockRules = {
  description:
    'INSUFFICIENT_STOCK (details.lines: itemCd, available, requested), SERVICE_HAS_NO_STOCK, RRA_CODE_INVALID (sarTyCd not an active class-12 code), TAX_RATE_MISSING',
};

documentRoute({
  method: 'get',
  path: '/api/v1/stock/warehouses',
  tag,
  summary: "The branch's warehouses",
  description: 'Default warehouse first; it is created on first use if the branch has none.',
  access: read,
  branchScoped: true,
  responses: { 200: { description: 'Warehouses', schema: z.array(warehouseSchema) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/stock/balances',
  tag,
  summary: 'Live stock balances',
  description:
    'One row per stocked item (not services) and warehouse of the branch, including items that never moved. `q` matches name, itemCd or barcode; `lowOnly=true` keeps qty ≤ safetyQty.',
  access: read,
  branchScoped: true,
  query: listStockBalancesQuerySchema,
  responses: { 200: { description: 'One page of balances', schema: paged(balanceSchema) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/stock/movements',
  tag,
  summary: 'Stock ledger movements',
  description: 'Newest sarNo first. Filters: itemId, sarTyCd, sourceType, from/to (Kigali calendar days, inclusive).',
  access: read,
  branchScoped: true,
  query: listStockMovementsQuerySchema,
  responses: { 200: { description: 'One page of movements', schema: paged(movementSchema) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/stock/movements/:id',
  tag,
  summary: 'One stock movement with its lines and VSDC messages',
  access: read,
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  responses: { 200: { description: 'The movement', schema: movementDetailSchema }, 404: { description: 'STOCK_MOVEMENT_NOT_FOUND' } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/stock/adjustments',
  tag,
  summary: 'Adjustment history',
  description: 'Newest first. Filters: type (06, 16, 15), from/to (Kigali calendar days, inclusive).',
  access: read,
  branchScoped: true,
  query: listStockAdjustmentsQuerySchema,
  responses: { 200: { description: 'One page of adjustments', schema: paged(adjustmentSchema) } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/stock/adjustments',
  tag,
  summary: 'Adjust or discard stock',
  description:
    'sarTyCd 06 (incoming adjustment), 16 (outgoing adjustment) or 15 (discarding), with a reason (≥ 5 characters). Posted through the stock ledger (sourceType ADJUSTMENT, regTyCd M) at the item cost; queues saveStockItems then saveStockMaster per item. Outgoing adjustments cannot make stock negative. Audited with the reason.',
  access: adjust,
  branchScoped: true,
  body: registry.register('CreateStockAdjustmentRequest', createStockAdjustmentSchema),
  responses: {
    201: { description: 'Adjustment posted', schema: adjustmentSchema },
    404: { description: 'ITEM_NOT_FOUND or WAREHOUSE_NOT_FOUND' },
    422: stockRules,
    423: deviceMissing,
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/stock/processing',
  tag,
  summary: 'Produce a finished item from its bill of materials',
  description:
    'One transaction: OUT 14 for every component (component qty × qty) and IN 05 for the finished item at the BOM unit cost. Rejected as a whole when any component is short. Audited.',
  access: adjust,
  branchScoped: true,
  body: registry.register('CreateStockProcessingRequest', createStockProcessingSchema),
  responses: {
    201: {
      description: 'Both movements posted',
      schema: z.object({ processingId: z.string().uuid(), unitCost: money('305.12'), consumed: movementDetailSchema, produced: movementDetailSchema }),
    },
    404: { description: 'ITEM_NOT_FOUND or WAREHOUSE_NOT_FOUND' },
    422: { description: `BOM_EMPTY, ITEM_INACTIVE, ${stockRules.description}` },
    423: deviceMissing,
  },
});

/* ---------- Inter-branch transfers (CMSR-46) ---------- */
const transferIdParams = z.object({ id: z.string().uuid().openapi({ description: 'Transfer id' }) });
const transferSchema = registry.register(
  'StockTransfer',
  z.object({
    id: z.string().uuid(),
    status: z.enum(TRANSFER_STATUSES).openapi({ description: 'SENT, RECEIVED, or DISCREPANCY when a line arrived short' }),
    fromBranchId: z.string().uuid(),
    fromBranchName: z.string(),
    toBranchId: z.string().uuid(),
    toBranchName: z.string(),
    sarNo: z.number().int().openapi({ description: 'The sender\'s stock movement number (movement 13)' }),
    note: z.string().nullable(),
    createdBy: z.string(),
    createdAt: z.string().datetime(),
    receivedBy: z.string().nullable(),
    receivedAt: z.string().datetime().nullable(),
    seenOnRraAt: z.string().datetime().nullable().openapi({ description: 'RRA lists the movement for the receiving branch' }),
    lines: z.array(
      z.object({
        itemId: z.string().uuid(),
        itemCd: z.string(),
        itemName: z.string(),
        sentQty: z.string(),
        receivedQty: z.string().nullable(),
        difference: z.string().nullable().openapi({ description: 'sent − received once received' }),
        unitCost: z.string().openapi({ description: 'Sender\'s unit cost: the receiver books the goods at it' }),
      }),
    ),
    hasDiscrepancy: z.boolean(),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/stock/transfers',
  tag,
  summary: 'Transfers sent or received by the active branch',
  description: 'direction=out lists what the branch sent, direction=in what was sent to it; without it both.',
  access: TRANSFER_READ_PERMISSIONS,
  query: listTransfersQuerySchema,
  responses: { 200: { description: 'Page of transfers', schema: z.object({ data: z.array(transferSchema), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/stock/transfers/destinations',
  tag,
  summary: 'Branches the active branch can send stock to',
  access: TRANSFER_WRITE_PERMISSIONS,
  responses: { 200: { description: 'Other active branches of the company', schema: z.object({ data: z.array(z.object({ id: z.string().uuid(), bhfId: z.string(), name: z.string() })) }) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/stock/transfers/sync',
  tag,
  summary: 'Ask RRA which movements were sent to the active branch',
  description: 'Calls /stock/selectStockItems and marks the matching transfers "seen on RRA". Informs the screen only: receiving does not wait for it.',
  access: TRANSFER_WRITE_PERMISSIONS,
  responses: {
    200: { description: 'Sync result', schema: z.object({ resultCd: z.string(), message: z.string(), seen: z.number(), lastReqDt: z.string() }) },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
    503: { description: 'VSDC_UNAVAILABLE' },
  },
});
documentRoute({
  method: 'get',
  path: '/api/v1/stock/transfers/:id',
  tag,
  summary: 'One transfer with sent and received quantities',
  access: TRANSFER_READ_PERMISSIONS,
  params: transferIdParams,
  responses: { 200: { description: 'Transfer', schema: transferSchema }, 404: { description: 'TRANSFER_NOT_FOUND' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/stock/transfers',
  tag,
  summary: 'Send stock to another branch (movement 13)',
  description:
    'Posts an OUT movement 13 (Outgoing - Stock Movement) at the average cost with custTin = the company TIN and custBhfId = the receiving branch, reported with saveStockItems + saveStockMaster. Never below zero stock.',
  access: TRANSFER_WRITE_PERMISSIONS,
  body: registry.register('CreateTransferRequest', createTransferSchema),
  responses: {
    201: { description: 'Transfer SENT', schema: transferSchema },
    404: { description: 'BRANCH_NOT_FOUND, ITEM_NOT_FOUND or WAREHOUSE_NOT_FOUND' },
    422: { description: 'TRANSFER_SAME_BRANCH, BRANCH_INACTIVE, SERVICE_HAS_NO_STOCK or INSUFFICIENT_STOCK' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});
documentRoute({
  method: 'post',
  path: '/api/v1/stock/transfers/:id/receive',
  tag,
  summary: 'Confirm what arrived (movement 04)',
  description:
    'Only the receiving branch. Every item needs its received quantity (0 up to the sent quantity). Posts an IN movement 04 for what arrived at the sender\'s unit cost. RECEIVED when all arrived, DISCREPANCY when a line is short; the differences are kept per line.',
  access: TRANSFER_WRITE_PERMISSIONS,
  params: transferIdParams,
  body: registry.register('ReceiveTransferRequest', receiveTransferSchema),
  responses: {
    200: { description: 'Transfer RECEIVED or DISCREPANCY', schema: transferSchema },
    404: { description: 'TRANSFER_NOT_FOUND' },
    409: { description: 'TRANSFER_ALREADY_RECEIVED' },
    422: { description: 'RECEIVED_EXCEEDS_SENT, TRANSFER_LINES_MISSING or TRANSFER_LINE_INVALID' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
  },
});

/* ---------- Stock counts, closing stock, batches / expiry, low stock (CMSR-47) ---------- */
const countIdParams = z.object({ id: z.string().uuid().openapi({ description: 'Stock count id' }) });
const countSchema = registry.register(
  'StockCount',
  z.object({
    id: z.string().uuid(),
    countNo: z.number().int(),
    status: z.enum(STOCK_COUNT_STATUSES),
    warehouseId: z.string().uuid(),
    warehouseName: z.string(),
    note: z.string().nullable(),
    snapshotAt: z.string().datetime(),
    createdBy: z.string(),
    createdAt: z.string().datetime(),
    postedBy: z.string().nullable(),
    postedAt: z.string().datetime().nullable(),
    lineCount: z.number().int(),
    countedCount: z.number().int(),
    varianceValue: money('-12500.00'),
    sarNos: z.array(z.number().int()).openapi({ description: 'Adjustment movements (06 more, 16 less) once posted' }),
  }),
);
const countLineSchema = z.object({
  itemId: z.string().uuid(),
  itemCd: z.string(),
  itemName: z.string(),
  barcode: z.string().nullable(),
  systemQty: qty(),
  countedQty: qty().nullable(),
  expectedQty: qty(),
  difference: qty('-2.000').nullable(),
  unitCost: money(),
  varianceValue: money('-70000.00').nullable(),
});
const countDetailSchema = registry.register('StockCountDetail', countSchema.extend({ lines: z.array(countLineSchema) }));
const countErrors = { 404: { description: 'COUNT_NOT_FOUND' }, 409: { description: 'COUNT_POSTED' } };

documentRoute({
  method: 'get',
  path: '/api/v1/stock/counts',
  tag,
  summary: 'Stock counts of the branch',
  access: STOCK_COUNT_READ_PERMISSIONS,
  branchScoped: true,
  query: listStockCountsQuerySchema,
  responses: { 200: { description: 'Page of counts, newest first', schema: paged(countSchema) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/stock/counts',
  tag,
  summary: 'Open a stock count',
  description: 'Snapshots the balances of the items holding stock in the warehouse. One OPEN count per warehouse.',
  access: STOCK_COUNT_WRITE_PERMISSIONS,
  branchScoped: true,
  body: registry.register('CreateStockCountRequest', createStockCountSchema),
  responses: { 201: { description: 'Count opened', schema: countDetailSchema }, 409: { description: 'COUNT_ALREADY_OPEN' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/stock/counts/:id',
  tag,
  summary: 'A count with its lines',
  description: 'expectedQty is the live balance while OPEN (snapshot plus movements since) and the value used at posting once POSTED. `q` matches name, itemCd or barcode.',
  access: STOCK_COUNT_READ_PERMISSIONS,
  branchScoped: true,
  params: countIdParams,
  query: stockCountLinesQuerySchema,
  responses: { 200: { description: 'Count', schema: countDetailSchema }, 404: { description: 'COUNT_NOT_FOUND' } },
});
documentRoute({
  method: 'put',
  path: '/api/v1/stock/counts/:id/lines',
  tag,
  summary: 'Save counted quantities',
  description: 'Sets countedQty per item (0 allowed); an item not yet on the count is added.',
  access: STOCK_COUNT_WRITE_PERMISSIONS,
  branchScoped: true,
  params: countIdParams,
  body: registry.register('SaveStockCountLinesRequest', saveStockCountLinesSchema),
  responses: { 200: { description: 'Count', schema: countDetailSchema }, ...countErrors, 422: { description: 'DUPLICATE_LINE or SERVICE_HAS_NO_STOCK' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/stock/counts/:id/post',
  tag,
  summary: 'Post the count as stock adjustments',
  description:
    'For every counted item: difference = countedQty − the ledger balance now. More → movement 06, less → movement 16 (remark "Stock count <no>"), through the stock ledger, so RRA receives them with saveStockItems + saveStockMaster. Uncounted items are left alone.',
  access: STOCK_COUNT_WRITE_PERMISSIONS,
  branchScoped: true,
  params: countIdParams,
  responses: { 200: { description: 'Count POSTED', schema: countDetailSchema }, ...countErrors, 422: { description: 'COUNT_EMPTY' }, 423: { description: 'DEVICE_NOT_INITIALIZED' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/stock/closing',
  tag,
  summary: 'Closing stock at the end of a day',
  description: 'The ledger replayed to 23:59:59 Africa/Kigali of `date`: balanceAfter and average cost of each item\'s last movement line. Items with a nil balance are left out.',
  access: STOCK_COUNT_READ_PERMISSIONS,
  branchScoped: true,
  query: closingStockQuerySchema,
  responses: {
    200: {
      description: 'Closing stock',
      schema: z.object({
        date: z.string(),
        totalValue: money(),
        rows: z.array(z.object({ itemId: z.string().uuid(), itemCd: z.string(), itemName: z.string(), warehouseId: z.string().uuid(), warehouseName: z.string(), qty: qty(), avgCost: money(), value: money() })),
      }),
    },
  },
});
documentRoute({
  method: 'get',
  path: '/api/v1/stock/batches',
  tag,
  summary: 'Batches with stock (expiry report)',
  description: 'Earliest expiry first. `expiringWithinDays` keeps batches that expire within that many days, expired ones included (daysLeft < 0).',
  access: STOCK_COUNT_READ_PERMISSIONS,
  branchScoped: true,
  query: listBatchesQuerySchema,
  responses: {
    200: {
      description: 'Batches',
      schema: z.object({
        data: z.array(z.object({ itemId: z.string().uuid(), itemCd: z.string(), itemName: z.string(), warehouseId: z.string().uuid(), warehouseName: z.string(), batchNo: z.string(), expiryDate: z.string().nullable(), qty: qty(), daysLeft: z.number().int().nullable() })),
      }),
    },
  },
});
documentRoute({
  method: 'get',
  path: '/api/v1/stock/low',
  tag,
  summary: 'Items below their safety quantity',
  access: STOCK_COUNT_READ_PERMISSIONS,
  branchScoped: true,
  query: lowStockQuerySchema,
  responses: {
    200: {
      description: 'Low-stock items',
      schema: z.object({ data: z.array(z.object({ itemId: z.string().uuid(), itemCd: z.string(), itemName: z.string(), warehouseId: z.string().uuid(), warehouseName: z.string(), qty: qty(), safetyQty: qty(), shortBy: qty() })) }),
    },
  },
});
