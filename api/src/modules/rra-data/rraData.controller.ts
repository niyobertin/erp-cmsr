import type { Request, Response } from 'express';
import type { ListNoticesQuery } from '@cmsr/shared';
import { tenantContext } from '../../lib/tenant.js';
import * as branches from './branches.service.js';
import type { RraDataContext } from './device.js';
import * as notices from './notices.service.js';

/** The caller's company, and the branch whose device to sync through (x-branch-id if assigned, else the active one). */
function context(req: Request): RraDataContext {
  const requested = req.header('x-branch-id')?.trim();
  const branchIds = req.user!.branchIds;
  const branchId = requested && branchIds.includes(requested) ? requested : req.user!.activeBranchId || undefined;
  return { ...tenantContext(req), branchId };
}

export async function syncNotices(req: Request, res: Response) {
  res.json(await notices.sync(context(req)));
}

export async function syncBranches(req: Request, res: Response) {
  res.json(await branches.syncFromRra(context(req)));
}

export async function listCompanySyncStates(req: Request, res: Response) {
  res.json({ data: await branches.listCompanySyncStates(tenantContext(req)) });
}

export async function listNotices(req: Request, res: Response) {
  res.json(await notices.list(req.query as unknown as ListNoticesQuery, tenantContext(req)));
}

export async function unreadCount(req: Request, res: Response) {
  res.json({ unread: await notices.unreadCount(tenantContext(req)) });
}

export async function markRead(req: Request, res: Response) {
  const { noticeNo } = req.params as unknown as { noticeNo: number };
  res.json(await notices.markRead(Number(noticeNo), tenantContext(req)));
}
