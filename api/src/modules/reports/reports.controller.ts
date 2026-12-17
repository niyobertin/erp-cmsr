import type { Request, Response } from 'express';
import type { XZReportData, DetailedReportKind, DetailedReportQuery, ListZReportsQuery, XReportQuery, MarginQuery, PluQuery, StockValuationQuery } from '@cmsr/shared';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as costing from './costing.service.js';
import * as xz from './xz.service.js';
import * as detailed from './detailed.service.js';
import * as exporters from './tableExport.js';
import { hasRraTemplate, paymentMethodNames, pluPdf, pluSheet, rraListPdf, rraListSheet } from './rraLists.js';
import { renderXzPdf } from './rraPdf.js';
import * as auditService from '../../lib/auditService.js';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';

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
const wantsPdf = (req: Request) => req.query.format === 'pdf';

/** Sends the X or Z report as a PDF on RRA's template, and records the export. */
async function sendXzPdf(req: Request, res: Response, data: XZReportData, name: string) {
  const file = await renderXzPdf({ data, methodNames: await paymentMethodNames(), generatedAt: new Date() });
  await prisma.$transaction((tx) => auditService.record(tx, { userId: req.user!.id, action: 'EXPORT', entity: data.reportType === 'Z' ? 'ZReport' : 'XReport', entityId: name, after: { format: 'pdf' }, ip: req.ip }));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`);
  res.send(file);
}
const dayOf = (iso: string) => iso.slice(0, 10);

export async function xReport(req: Request, res: Response) {
  const query = req.query as unknown as XReportQuery;
  const report = await xz.xReport(xzContext(req), query);
  const name = query.from || query.to ? [...new Set([query.from ?? query.to, query.to ?? query.from])].join('_') : dayOf(report.data.periodTo);
  if (wantsPdf(req)) return sendXzPdf(req, res, report.data, `X_Report_${name}`);
  res.json(report);
}
export async function printXReport(req: Request, res: Response) {
  res.json(await xz.printXReport(xzContext(req), req.query as unknown as XReportQuery));
}
export async function createZReport(req: Request, res: Response) {
  res.status(201).json(await xz.createZReport(xzContext(req)));
}
export async function listZReports(req: Request, res: Response) {
  res.json(await xz.listZReports(req.query as unknown as ListZReportsQuery, xzContext(req)));
}
export async function getZReport(req: Request, res: Response) {
  const report = await xz.getZReport(Number(req.params.no), xzContext(req));
  if (wantsPdf(req)) return sendXzPdf(req, res, { ...report.data, reportNo: report.reportNo }, `Z_Report_${dayOf(report.periodTo)}_No${report.reportNo}`);
  res.json(report);
}

export async function plu(req: Request, res: Response) {
  const query = req.query as unknown as PluQuery;
  const report = await costing.pluReport(query, context(req));
  if (query.format === 'json') {
    res.json(report);
    return;
  }
  if (query.format === 'sheet') {
    res.json(await pluSheet(report, context(req)));
    return;
  }
  const file = await pluPdf(report, context(req));
  await prisma.$transaction((tx) => auditService.record(tx, { userId: req.user!.id, action: 'EXPORT', entity: 'Report', entityId: 'plu', after: { format: 'pdf', rows: report.rows.length, from: report.from, to: report.to }, ip: req.ip }));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="PLU_${report.from}_${report.to}.pdf"`);
  res.send(file);
}

/** GET /reports/detailed/:kind: JSON table, or a CSV / Excel / PDF download of the same table (CMSR-78). */
export async function detailedReport(req: Request, res: Response) {
  const kind = req.params.kind as DetailedReportKind;
  const query = req.query as unknown as DetailedReportQuery;
  const ctx = context(req);
  // The sales, purchases and imports PDFs are RRA's own templates (items, buyer, foreign-currency amounts).
  if (query.format === 'pdf' && hasRraTemplate(kind)) {
    const { file, base } = await rraListPdf(kind, query, ctx);
    await prisma.$transaction((tx) => auditService.record(tx, { userId: req.user!.id, action: 'EXPORT', entity: 'Report', entityId: kind, after: { format: 'pdf', template: 'RRA', from: query.from, to: query.to }, ip: req.ip }));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.pdf"`);
    res.send(file);
    return;
  }
  if (query.format === 'sheet') {
    if (!hasRraTemplate(kind)) throw new AppError(400, 'NO_REPORT_SHEET', 'This report has no printed layout');
    res.json(await rraListSheet(kind, query, ctx));
    return;
  }
  const table = await detailed.detailedReport(kind, query, ctx);
  if (query.format === 'json') {
    res.json(table);
    return;
  }
  const company = await prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { tradeName: true, tin: true } });
  const base = `${kind}-${table.from ?? 'all'}${table.to ? `-${table.to}` : ''}`;
  const file =
    query.format === 'csv' ? { body: exporters.toCsvFile(table), type: 'text/csv; charset=utf-8', ext: 'csv' }
    : query.format === 'xls' ? { body: exporters.toExcelFile(table), type: 'application/vnd.ms-excel', ext: 'xls' }
    : { body: await exporters.toPdfFile(table, company), type: 'application/pdf', ext: 'pdf' };
  await prisma.$transaction((tx) =>
    auditService.record(tx, { userId: req.user!.id, action: 'EXPORT', entity: 'Report', entityId: kind, after: { format: query.format, rows: table.rows.length, from: table.from, to: table.to }, ip: req.ip }),
  );
  res.setHeader('Content-Type', file.type);
  res.setHeader('Content-Disposition', `attachment; filename="${base}.${file.ext}"`);
  res.send(file.body);
}
