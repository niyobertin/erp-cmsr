import type { Request, Response } from 'express';
import type {
  CreateStockAdjustment,
  CreateStockProcessing,
  ListStockAdjustmentsQuery,
  ListStockBalancesQuery,
  ListStockMovementsQuery,
} from '@cmsr/shared';
import { tenantContext } from '../../lib/tenant.js';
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
