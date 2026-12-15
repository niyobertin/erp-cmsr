import type { Request, Response } from 'express';
import type { CreateRunInput, MarkPaidInput, SaveRateInput, UpdatePayslipInput } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import { toExcelFile } from '../reports/tableExport.js';
import { renderPayslips, summaryTable } from './payroll.files.js';
import * as payroll from './payroll.service.js';
import * as rates from './rates.service.js';

const id = (req: Request) => req.params.id as string;
const companyOf = (req: Request) => requireCompany(tenantContext(req));
const ctxOf = (req: Request): payroll.PayrollCtx => ({ userId: req.user!.id, companyId: companyOf(req), ip: req.ip });
const companyInfo = (companyId: string) => prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { tradeName: true, tin: true } });

export const listRuns = async (req: Request, res: Response) => void res.json({ data: await payroll.listRuns(companyOf(req)) });
export const createRun = async (req: Request, res: Response) => void res.status(201).json(await payroll.createRun(req.body as CreateRunInput, ctxOf(req)));
export const getRun = async (req: Request, res: Response) => void res.json(await payroll.getRun(id(req), companyOf(req)));
export const updatePayslip = async (req: Request, res: Response) => void res.json(await payroll.updatePayslip(id(req), req.params.payslipId as string, req.body as UpdatePayslipInput, ctxOf(req)));
export const approve = async (req: Request, res: Response) => void res.json(await payroll.approveRun(id(req), ctxOf(req)));
export const markPaid = async (req: Request, res: Response) => void res.json(await payroll.markPaid(id(req), req.body as MarkPaidInput, ctxOf(req)));
export const listPayslips = async (req: Request, res: Response) => void res.json({ data: (await payroll.getRun(id(req), companyOf(req))).payslips });

const exportAudit = (req: Request, entity: string, entityId: string, what: string) =>
  prisma.$transaction((tx) => auditService.record(tx, { userId: req.user!.id, action: 'EXPORT', entity, entityId, after: { what }, ip: req.ip }));

export async function payslipPdf(req: Request, res: Response) {
  const companyId = companyOf(req);
  const slip = await payroll.getPayslip(id(req), companyId);
  const run = await payroll.getRun(slip.runId, companyId);
  await exportAudit(req, 'Payslip', slip.id, 'pdf');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="payslip-${slip.period}-${slip.employeeName.replace(/[^A-Za-z0-9]+/g, '-')}.pdf"`);
  res.send(await renderPayslips([slip], await companyInfo(companyId), run.status === 'DRAFT'));
}

export async function runPayslipsPdf(req: Request, res: Response) {
  const companyId = companyOf(req);
  const run = await payroll.getRun(id(req), companyId);
  await exportAudit(req, 'PayrollRun', run.id, 'payslips pdf');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="payslips-${run.period}.pdf"`);
  res.send(await renderPayslips(run.payslips, await companyInfo(companyId), run.status === 'DRAFT'));
}

export async function summary(req: Request, res: Response) {
  const run = await payroll.getRun(id(req), companyOf(req));
  await exportAudit(req, 'PayrollRun', run.id, 'summary');
  res.setHeader('Content-Type', 'application/vnd.ms-excel');
  res.setHeader('Content-Disposition', `attachment; filename="payroll-summary-${run.period}.xls"`);
  res.send(toExcelFile(summaryTable(run)));
}

export const listRates = async (req: Request, res: Response) => void res.json({ data: await rates.listRates(companyOf(req)) });
export const saveRate = async (req: Request, res: Response) => void res.json(await rates.saveRate(req.body as SaveRateInput, ctxOf(req)));
