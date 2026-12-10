import { Router } from 'express';
import { REPORT_READ_PERMISSIONS, marginQuerySchema, stockValuationQuerySchema } from '@cmsr/shared';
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
