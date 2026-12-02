import type { Request, Response } from 'express';
import type { ListRraCodesQuery, SearchItemClassesQuery, SyncKind } from '@cmsr/shared';
import { tenantContext } from '../../lib/tenant.js';
import * as codes from './codes.service.js';
import * as itemClasses from './itemClasses.service.js';
import * as service from './rra.service.js';

/** RRA codes change at most daily; dropdowns may cache them for 10 minutes. */
const CODES_CACHE = 'private, max-age=600';

function context(req: Request): service.RraContext {
  const requested = req.header('x-branch-id')?.trim();
  const branchIds = req.user!.branchIds;
  const branchId = requested && branchIds.includes(requested) ? requested : req.user!.activeBranchId || undefined;
  return { ...tenantContext(req), branchId };
}

export async function listCodes(req: Request, res: Response) {
  const { cls, includeInactive } = req.query as unknown as ListRraCodesQuery;
  res.set('Cache-Control', CODES_CACHE).json({ data: await codes.listCodes(cls, includeInactive) });
}

export async function listCodeClasses(_req: Request, res: Response) {
  res.json({ data: await service.listCodeClasses() });
}

export async function listSyncStates(_req: Request, res: Response) {
  res.json({ data: await service.listSyncStates() });
}

export const syncNow = (kind: SyncKind) =>
  async function sync(req: Request, res: Response) {
    res.json(await service.syncNow(kind, context(req)));
  };

export async function searchItemClasses(req: Request, res: Response) {
  res.json({ data: await itemClasses.search(req.query as unknown as SearchItemClassesQuery) });
}
