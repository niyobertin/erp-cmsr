import { createHash } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, POS_PERMISSIONS, fefoQuerySchema, type FefoQuery } from '@cmsr/shared';
import { validate } from '../../middleware/validate.js';
import { fefoSuggestion } from '../stock/counts.service.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import { bootstrap } from './pos.service.js';

/**
 * /api/v1/pos — till start-up data (CMSR-49). The ETag is a hash of the content (generatedAt left out),
 * so a till that polls every 15 minutes gets 304 Not Modified until something changed.
 */
export const posRouter: Router = Router();
posRouter.get(
  '/bootstrap',
  requirePermission(...POS_PERMISSIONS, PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW),
  branchScope,
  async (req: Request, res: Response) => {
  const ctx = tenantContext(req);
  const data = await bootstrap({ userId: ctx.userId, roleId: req.user!.roleId, companyId: requireCompany(ctx), branchId: req.branchId! });
  const etag = `"${createHash('sha256').update(JSON.stringify(data)).digest('base64url').slice(0, 32)}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  const sent = req.header('if-none-match');
  if (sent && sent.split(',').map((tag) => tag.trim().replace(/^W\//, '')).includes(etag)) {
    res.status(304).end();
    return;
  }
  res.json({ ...data, generatedAt: new Date().toISOString() });
  },
);

/** GET /pos/fefo-suggestion?itemId=: the batches a cashier should take from, earliest expiry first (CMSR-47). */
posRouter.get(
  '/fefo-suggestion',
  requirePermission(...POS_PERMISSIONS, PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW),
  branchScope,
  validate({ query: fefoQuerySchema }),
  async (req: Request, res: Response) => {
    const ctx = tenantContext(req);
    res.json(await fefoSuggestion(req.query as unknown as FefoQuery, { ...ctx, branchId: req.branchId! }));
  },
);
