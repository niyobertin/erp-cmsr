import { Router, type Request, type Response } from 'express';
import { AUDITOR_PERMISSIONS, auditTableQuerySchema, type AuditTableQuery } from '@cmsr/shared';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as service from './auditData.service.js';

const companyId = (req: Request) => requireCompany(tenantContext(req));

/** /api/v1/audit — read-only auditor views of the configuration and the company's data (CMSR-82, CIS 7.26). GET only. */
export const auditDataRouter: Router = Router();
auditDataRouter.get('/overview', requirePermission(...AUDITOR_PERMISSIONS), async (req: Request, res: Response) => {
  res.json(await service.overview(companyId(req)));
});
auditDataRouter.get('/tables', requirePermission(...AUDITOR_PERMISSIONS), async (req: Request, res: Response) => {
  res.json({ data: await service.listTables(companyId(req)) });
});
auditDataRouter.get(
  '/tables/:name',
  requirePermission(...AUDITOR_PERMISSIONS),
  validate({ params: z.object({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,62}$/) }), query: auditTableQuerySchema }),
  async (req: Request, res: Response) => {
    res.json(await service.tableRows(req.params.name as string, req.query as unknown as AuditTableQuery, companyId(req)));
  },
);
