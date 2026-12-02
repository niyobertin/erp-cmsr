import type { Request, Response } from 'express';
import type { DashboardQuery } from '@cmsr/shared';
import * as service from './dashboard.service.js';

export async function getSummary(req: Request, res: Response) {
  res.json(await service.getSummary(req.query as DashboardQuery, { branchId: req.branchId! }));
}
