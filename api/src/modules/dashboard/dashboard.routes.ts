import { Router } from 'express';
import { PERMISSIONS, dashboardQuerySchema } from '@cmsr/shared';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './dashboard.controller.js';

/** Roles that may see the business figures on the dashboard. */
export const DASHBOARD_ACCESS = [PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW] as const;

/** /api/v1/dashboard — read-only business summary of the active branch. */
export const dashboardRouter: Router = Router();
dashboardRouter.get(
  '/summary',
  requirePermission(...DASHBOARD_ACCESS),
  branchScope,
  validate({ query: dashboardQuerySchema }),
  controller.getSummary,
);
