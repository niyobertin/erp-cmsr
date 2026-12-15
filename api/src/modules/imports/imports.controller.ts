import { pullStatus } from '../rra/pullStatus.js';
import type { Request, Response } from 'express';
import type { ApproveImportInput, CancelImportInput, ListImportsQuery, MapImportInput, SyncImportsInput } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import { clientFor } from '../rra/rra.service.js';
import { findSyncDevice } from '../rra/rra.sync.js';
import * as decisions from './imports.decisions.js';
import * as service from './imports.service.js';

const ctxOf = (req: Request) => ({ userId: req.user!.id, companyId: requireCompany(tenantContext(req)), branchId: req.branchId!, ip: req.ip });

export async function list(req: Request, res: Response) {
  res.json(await service.listImports(req.query as unknown as ListImportsQuery, ctxOf(req)));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getImport(req.params.id as string, ctxOf(req)));
}

/** POST /rra/sync/imports: pulls the branch's import declarations from RRA now. */
export async function sync(req: Request, res: Response) {
  const ctx = ctxOf(req);
  const device = await findSyncDevice(prisma, { branchId: ctx.branchId, companyId: ctx.companyId });
  if (!device || !(await prisma.device.findFirst({ where: { id: device.id, branchId: ctx.branchId } }))) {
    throw new AppError(423, 'DEVICE_NOT_INITIALIZED', "Initialize this branch's VSDC device first");
  }
  try {
    res.json(await service.syncImports(prisma, clientFor(device), { ...ctx, lastReqDt: (req.body as SyncImportsInput).lastReqDt }));
  } catch (error) {
    if (error instanceof VsdcUnavailableError) throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Try again in a moment.');
    throw error;
  }
}

export async function map(req: Request, res: Response) {
  res.json(await decisions.mapImport(req.params.id as string, req.body as MapImportInput, ctxOf(req)));
}

export async function approve(req: Request, res: Response) {
  res.json(await decisions.approveImport(req.params.id as string, req.body as ApproveImportInput, ctxOf(req)));
}

export async function cancel(req: Request, res: Response) {
  res.json(await decisions.cancelImport(req.params.id as string, req.body as CancelImportInput, ctxOf(req)));
}

/** GET /imports/sync-state: the request date RRA was last asked from. */
export async function pullStatusOf(req: Request, res: Response) {
  res.json(await pullStatus('imports', req.branchId!));
}
