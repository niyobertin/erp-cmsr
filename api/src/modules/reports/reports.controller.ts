import type { Request, Response } from 'express';
import type { ListZReportsQuery, MarginQuery, PluQuery, StockValuationQuery } from '@cmsr/shared';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as costing from './costing.service.js';
import * as xz from './xz.service.js';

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

/* ---------- X and Z reports (CMSR-76) ---------- */
const xzContext = (req: Request) => ({ ...context(req), userId: req.user!.id, ip: req.ip });
export async function xReport(req: Request, res: Response) {
  res.json(await xz.xReport(xzContext(req)));
}
export async function printXReport(req: Request, res: Response) {
  res.json(await xz.printXReport(xzContext(req)));
}
export async function createZReport(req: Request, res: Response) {
  res.status(201).json(await xz.createZReport(xzContext(req)));
}
export async function listZReports(req: Request, res: Response) {
  res.json(await xz.listZReports(req.query as unknown as ListZReportsQuery, xzContext(req)));
}
export async function getZReport(req: Request, res: Response) {
  res.json(await xz.getZReport(Number(req.params.no), xzContext(req)));
}

export async function plu(req: Request, res: Response) {
  res.json(await costing.pluReport(req.query as unknown as PluQuery, context(req)));
}
