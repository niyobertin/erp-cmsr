import { Router } from 'express';
import { detailedReportQuerySchema, REPORT_READ_PERMISSIONS, DETAILED_REPORT_KINDS, DETAILED_REPORT_PERMISSIONS, XZ_READ_PERMISSIONS, XZ_WRITE_PERMISSIONS, listZReportsQuerySchema, xzFormatQuerySchema, xReportQuerySchema, marginQuerySchema, pluQuerySchema, stockValuationQuerySchema } from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './reports.controller.js';

/** Business reports are for reports.all; the Auditor reads them through audit.view. */
export const REPORT_ACCESS = REPORT_READ_PERMISSIONS;

/** /api/v1/reports — read-only reports of the active branch. */
export const reportsRouter: Router = Router();
reportsRouter.get(
  '/stock-valuation',
  requirePermission(...REPORT_ACCESS),
  branchScope,
  validate({ query: stockValuationQuerySchema }),
  controller.stockValuation,
);
reportsRouter.get(
  '/margin',
  requirePermission(...REPORT_ACCESS),
  branchScope,
  validate({ query: marginQuerySchema }),
  controller.margin,
);

/* ---------- X and Z reports (CMSR-76): reports.xz to create, also reports.all / audit.view to read ---------- */
const zNoParams = z.object({ no: z.coerce.number().int().min(1) });
reportsRouter.get('/x', requirePermission(...XZ_READ_PERMISSIONS), branchScope, validate({ query: xReportQuerySchema }), controller.xReport);
reportsRouter.post('/x/print', requirePermission(...XZ_WRITE_PERMISSIONS), branchScope, validate({ query: xReportQuerySchema }), audit('CREATE', 'XReport'), controller.printXReport);
reportsRouter.post('/z', requirePermission(...XZ_WRITE_PERMISSIONS), branchScope, audit('CREATE', 'ZReport'), controller.createZReport);
reportsRouter.get('/z', requirePermission(...XZ_READ_PERMISSIONS), branchScope, validate({ query: listZReportsQuerySchema }), controller.listZReports);
reportsRouter.get('/z/:no', requirePermission(...XZ_READ_PERMISSIONS), branchScope, validate({ params: zNoParams, query: xzFormatQuerySchema }), controller.getZReport);

/* ---------- PLU report (CMSR-77): the cashier role reads it too, as RRA test T21 asks for it at the till ---------- */
reportsRouter.get('/plu', requirePermission(...XZ_READ_PERMISSIONS), branchScope, validate({ query: pluQuerySchema }), controller.plu);

/* ---------- Detailed reports with export (CMSR-78): reports.all and audit.view ---------- */
reportsRouter.get(
  '/detailed/:kind',
  requirePermission(...DETAILED_REPORT_PERMISSIONS),
  branchScope,
  validate({ params: z.object({ kind: z.enum(DETAILED_REPORT_KINDS) }), query: detailedReportQuerySchema }),
  controller.detailedReport,
);
