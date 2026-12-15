import type { Request, Response } from 'express';
import type { DashboardQuery, OverviewQuery } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as service from './dashboard.service.js';
import * as overview from './overview.service.js';

export async function getSummary(req: Request, res: Response) {
  res.json(await service.getSummary(req.query as DashboardQuery, { branchId: req.branchId! }));
}

/** GET /dashboard/overview: the active branch, or another branch the caller is assigned to. */
export async function getOverview(req: Request, res: Response) {
  const query = req.query as unknown as OverviewQuery;
  const branchId = query.branchId ?? req.branchId!;
  if (!req.user!.branchIds.includes(branchId)) throw new AppError(403, 'BRANCH_FORBIDDEN', 'You are not assigned to this branch');
  res.json(await overview.getOverview(query.date, { companyId: requireCompany(tenantContext(req)), branchId }));
}
