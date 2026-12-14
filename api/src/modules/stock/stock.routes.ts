import { Router } from 'express';
import {
  STOCK_COUNT_READ_PERMISSIONS,
  STOCK_COUNT_WRITE_PERMISSIONS,
  closingStockQuerySchema,
  createStockCountSchema,
  listBatchesQuerySchema,
  listStockCountsQuerySchema,
  lowStockQuerySchema,
  saveStockCountLinesSchema,
  stockCountLinesQuerySchema,
  TRANSFER_READ_PERMISSIONS,
  TRANSFER_WRITE_PERMISSIONS,
  createTransferSchema,
  listTransfersQuerySchema,
  receiveTransferSchema,
  STOCK_ADJUST_PERMISSIONS,
  STOCK_READ_PERMISSIONS,
  createStockAdjustmentSchema,
  createStockProcessingSchema,
  listStockAdjustmentsQuerySchema,
  listStockBalancesQuerySchema,
  listStockMovementsQuerySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './stock.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const read = () => requirePermission(...STOCK_READ_PERMISSIONS);
const adjust = () => requirePermission(...STOCK_ADJUST_PERMISSIONS);

/**
 * /api/v1/stock — stock ledger (CMSR-43) and adjustments / processing (CMSR-44). Branch data: every
 * route runs branchScope and every query filters by req.branchId.
 */
export const stockRouter: Router = Router();
stockRouter.get('/warehouses', read(), branchScope, controller.warehouses);
stockRouter.get('/balances', read(), branchScope, validate({ query: listStockBalancesQuerySchema }), controller.balances);
stockRouter.get('/movements', read(), branchScope, validate({ query: listStockMovementsQuerySchema }), controller.movements);
stockRouter.get('/movements/:id', read(), branchScope, validate({ params: idParams }), controller.movement);
stockRouter.get('/adjustments', read(), branchScope, validate({ query: listStockAdjustmentsQuerySchema }), controller.listAdjustments);
stockRouter.post(
  '/adjustments',
  adjust(),
  branchScope,
  validate({ body: createStockAdjustmentSchema }),
  audit('CREATE', 'StockAdjustment'),
  controller.createAdjustment,
);
stockRouter.post(
  '/processing',
  adjust(),
  branchScope,
  validate({ body: createStockProcessingSchema }),
  audit('CREATE', 'StockProcessing'),
  controller.createProcessing,
);

/* ---------- Inter-branch transfers (CMSR-46): send 13 from the active branch, receive 04 at the other ---------- */
const transferRead = () => requirePermission(...TRANSFER_READ_PERMISSIONS);
const transferWrite = () => requirePermission(...TRANSFER_WRITE_PERMISSIONS);
stockRouter.get('/transfers', transferRead(), branchScope, validate({ query: listTransfersQuerySchema }), controller.listTransfers);
stockRouter.get('/transfers/destinations', transferWrite(), branchScope, controller.transferDestinations);
stockRouter.post('/transfers/sync', transferWrite(), branchScope, audit('UPDATE', 'SyncState'), controller.syncTransfers);
stockRouter.get('/transfers/:id', transferRead(), branchScope, validate({ params: idParams }), controller.getTransfer);
stockRouter.post('/transfers', transferWrite(), branchScope, validate({ body: createTransferSchema }), audit('CREATE', 'StockTransfer'), controller.createTransfer);
stockRouter.post(
  '/transfers/:id/receive',
  transferWrite(),
  branchScope,
  validate({ params: idParams, body: receiveTransferSchema }),
  audit('UPDATE', 'StockTransfer'),
  controller.receiveTransfer,
);

/* ---------- Stock counts, closing stock, batches / expiry, low stock (CMSR-47) ---------- */
const countRead = () => requirePermission(...STOCK_COUNT_READ_PERMISSIONS);
const countWrite = () => requirePermission(...STOCK_COUNT_WRITE_PERMISSIONS);
stockRouter.get('/counts', countRead(), branchScope, validate({ query: listStockCountsQuerySchema }), controller.listCounts);
stockRouter.post('/counts', countWrite(), branchScope, validate({ body: createStockCountSchema }), audit('CREATE', 'StockCount'), controller.createCount);
stockRouter.get('/counts/:id', countRead(), branchScope, validate({ params: idParams, query: stockCountLinesQuerySchema }), controller.getCount);
stockRouter.put('/counts/:id/lines', countWrite(), branchScope, validate({ params: idParams, body: saveStockCountLinesSchema }), audit('UPDATE', 'StockCount'), controller.saveCountLines);
stockRouter.post('/counts/:id/post', countWrite(), branchScope, validate({ params: idParams }), audit('UPDATE', 'StockCount'), controller.postCount);
stockRouter.get('/closing', countRead(), branchScope, validate({ query: closingStockQuerySchema }), controller.closingStock);
stockRouter.get('/batches', countRead(), branchScope, validate({ query: listBatchesQuerySchema }), controller.listBatches);
stockRouter.get('/low', countRead(), branchScope, validate({ query: lowStockQuerySchema }), controller.lowStock);
