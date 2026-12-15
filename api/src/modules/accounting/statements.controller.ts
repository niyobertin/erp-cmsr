import type { Request, Response } from 'express';
import type { BalanceSheetQuery, ProfitLossQuery, TrialBalanceQuery } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as exporters from '../reports/tableExport.js';
import * as statements from './statements.service.js';

const companyOf = (req: Request) => requireCompany(tenantContext(req));
const ctx = (req: Request): statements.StatementCtx => ({ companyId: companyOf(req), userId: req.user!.id, branchIds: req.user!.branchIds, ip: req.ip });

/** JSON, or the same statement as CSV / Excel / PDF (audited as EXPORT). */
async function send(req: Request, res: Response, kind: string, format: string, json: unknown, table: () => exporters.ExportTable, base: string) {
  if (format === 'json') {
    res.json(json);
    return;
  }
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyOf(req) }, select: { tradeName: true, tin: true } });
  const built = table();
  const file =
    format === 'csv' ? { body: exporters.toCsvFile(built), type: 'text/csv; charset=utf-8', ext: 'csv' }
    : format === 'xls' ? { body: exporters.toExcelFile(built), type: 'application/vnd.ms-excel', ext: 'xls' }
    : { body: await exporters.toPdfFile(built, company), type: 'application/pdf', ext: 'pdf' };
  await prisma.$transaction((tx) => auditService.record(tx, { userId: req.user!.id, action: 'EXPORT', entity: 'Report', entityId: kind, after: { format, rows: built.rows.length }, ip: req.ip }));
  res.setHeader('Content-Type', file.type);
  res.setHeader('Content-Disposition', `attachment; filename="${base}.${file.ext}"`);
  res.send(file.body);
}

export async function trialBalance(req: Request, res: Response) {
  const query = req.query as unknown as TrialBalanceQuery;
  const report = await statements.trialBalance(query, ctx(req));
  await send(req, res, 'trial-balance', query.format, report, () => statements.trialBalanceTable(report), `trial-balance-${report.asOf}`);
}
export async function profitLoss(req: Request, res: Response) {
  const query = req.query as unknown as ProfitLossQuery;
  const report = await statements.profitLoss(query, ctx(req));
  await send(req, res, 'profit-loss', query.format, report, () => statements.profitLossTable(report), `profit-loss-${report.from}-${report.to}`);
}
export async function balanceSheet(req: Request, res: Response) {
  const query = req.query as unknown as BalanceSheetQuery;
  const report = await statements.balanceSheet(query, ctx(req));
  await send(req, res, 'balance-sheet', query.format, report, () => statements.balanceSheetTable(report), `balance-sheet-${report.asOf}`);
}
export async function listPeriods(req: Request, res: Response) {
  res.json(await statements.listPeriods({ companyId: companyOf(req) }));
}
export async function closePeriod(req: Request, res: Response) {
  res.json(await statements.closePeriod(req.params.period as string, { companyId: companyOf(req), userId: req.user!.id, ip: req.ip }));
}
