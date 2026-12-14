import type { Request, Response } from 'express';
import type {
  ClosingStockQuery,
  CreateStockCount,
  ListBatchesQuery,
  ListStockCountsQuery,
  SaveStockCountLines,
  StockCountLinesQuery,
  CreateTransfer,
  ListTransfersQuery,
  ReceiveTransfer,
  CreateStockAdjustment,
  CreateStockProcessing,
  ListStockAdjustmentsQuery,
  ListStockBalancesQuery,
  ListStockMovementsQuery,
} from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { tenantContext } from '../../lib/tenant.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import { clientFor } from '../rra/rra.service.js';
import { findSyncDevice } from '../rra/rra.sync.js';
import * as transfers from './transfers.service.js';
import * as counts from './counts.service.js';
import * as adjustments from './adjustments.service.js';
import * as service from './stock.service.js';
import type { StockContext } from './stock.service.js';
import { listWarehouses } from './warehouses.service.js';

/** branchScope has set req.branchId: every stock query filters by it. */
const context = (req: Request): StockContext => ({ ...tenantContext(req), branchId: req.branchId! });

export async function warehouses(req: Request, res: Response) {
  res.json(await listWarehouses(context(req).branchId));
}

export async function balances(req: Request, res: Response) {
  res.json(await service.listBalances(req.query as unknown as ListStockBalancesQuery, context(req)));
}

export async function movements(req: Request, res: Response) {
  res.json(await service.listMovements(req.query as unknown as ListStockMovementsQuery, context(req)));
}

export async function movement(req: Request, res: Response) {
  res.json(await service.getMovement(req.params.id as string, context(req)));
}

export async function listAdjustments(req: Request, res: Response) {
  res.json(await adjustments.listAdjustments(req.query as unknown as ListStockAdjustmentsQuery, context(req)));
}

export async function createAdjustment(req: Request, res: Response) {
  res.status(201).json(await adjustments.createAdjustment(req.body as CreateStockAdjustment, context(req)));
}

export async function createProcessing(req: Request, res: Response) {
  res.status(201).json(await adjustments.createProcessing(req.body as CreateStockProcessing, context(req)));
}

/* ---------- Inter-branch transfers (CMSR-46) ---------- */

export async function listTransfers(req: Request, res: Response) {
  res.json(await transfers.listTransfers(req.query as unknown as ListTransfersQuery, context(req)));
}

export async function transferDestinations(req: Request, res: Response) {
  res.json({ data: await transfers.listDestinations(context(req)) });
}

export async function getTransfer(req: Request, res: Response) {
  res.json(await transfers.getTransfer(req.params.id as string, context(req)));
}

export async function createTransfer(req: Request, res: Response) {
  res.status(201).json(await transfers.createTransfer(req.body as CreateTransfer, context(req)));
}

export async function receiveTransfer(req: Request, res: Response) {
  res.json(await transfers.receiveTransfer(req.params.id as string, req.body as ReceiveTransfer, context(req)));
}

/** POST /stock/transfers/sync: asks RRA now which movements were sent to the active branch. */
export async function syncTransfers(req: Request, res: Response) {
  const ctx = context(req);
  const device = await findSyncDevice(prisma, { branchId: ctx.branchId, companyId: ctx.companyId! });
  if (!device || !(await prisma.device.findFirst({ where: { id: device.id, branchId: ctx.branchId } }))) {
    throw new AppError(423, 'DEVICE_NOT_INITIALIZED', "Initialize this branch's VSDC device first");
  }
  try {
    res.json(await transfers.syncTransfersSeen(prisma, clientFor(device), { companyId: ctx.companyId!, branchId: ctx.branchId, userId: ctx.userId, ip: ctx.ip }));
  } catch (error) {
    if (error instanceof VsdcUnavailableError) throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Try again in a moment.');
    throw error;
  }
}

/* ---------- Counts, closing stock, batches, low stock (CMSR-47) ---------- */
export async function listCounts(req: Request, res: Response) {
  res.json(await counts.listCounts(req.query as unknown as ListStockCountsQuery, context(req)));
}
export async function createCount(req: Request, res: Response) {
  res.status(201).json(await counts.createCount(req.body as CreateStockCount, context(req)));
}
export async function getCount(req: Request, res: Response) {
  res.json(await counts.getCount(req.params.id as string, context(req), req.query as unknown as StockCountLinesQuery));
}
export async function saveCountLines(req: Request, res: Response) {
  res.json(await counts.saveLines(req.params.id as string, req.body as SaveStockCountLines, context(req)));
}
export async function postCount(req: Request, res: Response) {
  res.json(await counts.postCount(req.params.id as string, context(req)));
}
export async function closingStock(req: Request, res: Response) {
  res.json(await counts.closingStock(req.query as unknown as ClosingStockQuery, context(req)));
}
export async function listBatches(req: Request, res: Response) {
  res.json({ data: await counts.listBatches(req.query as unknown as ListBatchesQuery, context(req)) });
}
export async function lowStock(req: Request, res: Response) {
  res.json({ data: await counts.lowStock((req.query as { warehouseId?: string }).warehouseId, context(req)) });
}
