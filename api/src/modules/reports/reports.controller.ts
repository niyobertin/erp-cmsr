import type { Request, Response } from 'express';
import type { MarginQuery, StockValuationQuery } from '@cmsr/shared';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as costing from './costing.service.js';

/** branchScope has set req.branchId: every report filters by it and by the caller's company. */
const context = (req: Request): costing.ReportContext => ({
  companyId: requireCompany(tenantContext(req)),
  branchId: req.branchId!,
});

export async function stockValuation(req: Request, res: Response) {
  res.json(await costing.stockValuation(req.query as unknown as StockValuationQuery, context(req)));
}

export async function margin(req: Request, res: Response) {
  res.json(await costing.margin(req.query as unknown as MarginQuery, context(req)));
}
