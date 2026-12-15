import type { Request, Response } from 'express';
import type { AgeingQuery, CreateExpense, CreateReconciliation, ImportStatement, ListExpensesQuery, ReconciliationQuery, SaveMatches } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as exporters from '../reports/tableExport.js';
import * as ageing from './ageing.service.js';
import * as bank from './bankRec.service.js';
import * as expenses from './expenses.service.js';

const id = (req: Request) => req.params.id as string;
const companyOf = (req: Request) => requireCompany(tenantContext(req));
const actor = (req: Request) => ({ userId: req.user!.id, companyId: companyOf(req), ip: req.ip });

/** GET /ar/ageing and /ap/ageing: JSON, or the same table as CSV / Excel / PDF (audited as EXPORT). */
export const ageingReport = (kind: 'AR' | 'AP') => async (req: Request, res: Response) => {
  const query = req.query as unknown as AgeingQuery;
  const companyId = companyOf(req);
  const report = kind === 'AR' ? await ageing.arAgeing(companyId, query.asOf) : await ageing.apAgeing(companyId, query.asOf);
  if (query.format === 'json') {
    res.json(report);
    return;
  }
  const table = ageing.ageingTable(report);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { tradeName: true, tin: true } });
  const file =
    query.format === 'csv' ? { body: exporters.toCsvFile(table), type: 'text/csv; charset=utf-8', ext: 'csv' }
    : query.format === 'xls' ? { body: exporters.toExcelFile(table), type: 'application/vnd.ms-excel', ext: 'xls' }
    : { body: await exporters.toPdfFile(table, company), type: 'application/pdf', ext: 'pdf' };
  await prisma.$transaction((tx) =>
    auditService.record(tx, { userId: req.user!.id, action: 'EXPORT', entity: 'Report', entityId: `${kind.toLowerCase()}-ageing`, after: { format: query.format, asOf: report.asOf, parties: report.parties.length }, ip: req.ip }),
  );
  res.setHeader('Content-Type', file.type);
  res.setHeader('Content-Disposition', `attachment; filename="${kind.toLowerCase()}-ageing-${report.asOf}.${file.ext}"`);
  res.send(file.body);
};

export async function listExpenses(req: Request, res: Response) {
  res.json(await expenses.listExpenses(req.query as unknown as ListExpensesQuery, { companyId: companyOf(req) }));
}
export async function createExpense(req: Request, res: Response) {
  res.status(201).json(await expenses.createExpense(req.body as CreateExpense, { ...actor(req), branchId: req.branchId! }));
}
export async function getExpense(req: Request, res: Response) {
  res.json(await expenses.getExpense(id(req), { companyId: companyOf(req) }));
}
/** PUT /expenses/:id/attachment: the raw file as the body (PDF, JPG or PNG, up to 5 MB); the name in x-file-name. */
export async function attach(req: Request, res: Response) {
  if (!Buffer.isBuffer(req.body)) throw new AppError(415, 'ATTACHMENT_TYPE_NOT_ALLOWED', 'Attach a PDF, JPG or PNG file');
  const name = decodeURIComponent(req.header('x-file-name') ?? 'receipt').replace(/[\r\n"\\/]/g, '_');
  res.json(await expenses.attachFile(id(req), { buffer: req.body, mime: (req.header('content-type') ?? '').split(';')[0]!.trim(), name }, { ...actor(req), branchId: req.branchId ?? '' }));
}
export async function download(req: Request, res: Response) {
  const file = await expenses.readAttachment(id(req), { companyId: companyOf(req) });
  res.setHeader('Content-Type', file.mime);
  res.setHeader('Content-Disposition', `inline; filename="${file.name}"`);
  res.send(file.buffer);
}

export async function listReconciliations(req: Request, res: Response) {
  res.json(await bank.listReconciliations({ companyId: companyOf(req) }, req.query.bankAccountId as string | undefined));
}
export async function createReconciliation(req: Request, res: Response) {
  res.status(201).json(await bank.createReconciliation(req.body as CreateReconciliation, actor(req)));
}
export async function getReconciliation(req: Request, res: Response) {
  res.json(await bank.getReconciliation(id(req), (req.query as unknown as ReconciliationQuery).windowDays ?? 5, { companyId: companyOf(req) }));
}
export async function importStatement(req: Request, res: Response) {
  res.status(201).json(await bank.importStatement(id(req), (req.body as ImportStatement).csv, actor(req)));
}
export async function saveMatches(req: Request, res: Response) {
  res.json(await bank.saveMatches(id(req), req.body as SaveMatches, actor(req)));
}
export async function closeReconciliation(req: Request, res: Response) {
  res.json(await bank.closeReconciliation(id(req), actor(req)));
}
