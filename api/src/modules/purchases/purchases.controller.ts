import { pullStatus } from '../rra/pullStatus.js';
import type { Request, Response } from 'express';
import type { AcceptIncomingPurchase, CreatePurchase, ListIncomingPurchasesQuery, ListPurchasesQuery, PurchaseReturn, RejectIncomingPurchase } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import { clientFor } from '../rra/rra.service.js';
import { findSyncDevice } from '../rra/rra.sync.js';
import * as service from './incoming.service.js';
import * as manual from './manual.service.js';

const context = (req: Request): service.PurchaseContext => ({
  userId: req.user!.id,
  companyId: requireCompany(tenantContext(req)),
  branchId: req.branchId!,
  ip: req.ip,
});

export async function listIncoming(req: Request, res: Response) {
  res.json(await service.listIncoming(req.query as unknown as ListIncomingPurchasesQuery, context(req)));
}

export async function getIncoming(req: Request, res: Response) {
  res.json(await service.getIncoming(String(req.params.id), context(req)));
}

/** POST /purchases/incoming/sync: pulls the branch's purchases from RRA now. */
export async function syncIncoming(req: Request, res: Response) {
  const ctx = context(req);
  const device = await findSyncDevice(prisma, { branchId: ctx.branchId, companyId: ctx.companyId });
  if (!device || !(await prisma.device.findFirst({ where: { id: device.id, branchId: ctx.branchId } }))) {
    throw new AppError(423, 'DEVICE_NOT_INITIALIZED', "Initialize this branch's VSDC device first");
  }
  try {
    res.json(await service.syncIncomingPurchases(prisma, clientFor(device), { companyId: ctx.companyId, branchId: ctx.branchId, userId: ctx.userId, ip: ctx.ip }));
  } catch (error) {
    if (error instanceof VsdcUnavailableError) throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Try again in a moment.');
    throw error;
  }
}

export async function acceptIncoming(req: Request, res: Response) {
  res.json(await service.acceptIncoming(String(req.params.id), req.body as AcceptIncomingPurchase, context(req)));
}

export async function rejectIncoming(req: Request, res: Response) {
  res.json(await service.rejectIncoming(String(req.params.id), req.body as RejectIncomingPurchase, context(req)));
}

export async function listPurchases(req: Request, res: Response) {
  res.json(await manual.listPurchases(req.query as unknown as ListPurchasesQuery, context(req)));
}

export async function getPurchase(req: Request, res: Response) {
  res.json(await manual.getPurchase(String(req.params.id), context(req)));
}

export async function createPurchase(req: Request, res: Response) {
  res.status(201).json(await manual.createPurchase(req.body as CreatePurchase, context(req)));
}

export async function createReturn(req: Request, res: Response) {
  res.status(201).json(await manual.createPurchaseReturn(String(req.params.id), req.body as PurchaseReturn, context(req)));
}

/** GET /purchases/incoming/sync-state: the request date RRA was last asked from. */
export async function incomingPullStatus(req: Request, res: Response) {
  res.json(await pullStatus('purchases', req.branchId!));
}
