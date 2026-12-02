import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, listOutboxQuerySchema, type ListOutboxQuery } from '@cmsr/shared';
import { z } from 'zod';
import * as outbox from '../../lib/outbox/outbox.service.js';
import { tenantContext } from '../../lib/tenant.js';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';

export const outboxIdParams = z.object({ id: z.string().regex(/^\d{1,18}$/, 'Outbox ids are numbers') });

/** /api/v1/vsdc/outbox — the RRA sync queue of the caller's company (CMSR-31). */
export const outboxRouter: Router = Router();

outboxRouter.get(
  '/',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW),
  validate({ query: listOutboxQuerySchema }),
  async (req: Request, res: Response) => {
    res.json(await outbox.list(req.query as unknown as ListOutboxQuery, tenantContext(req)));
  },
);

outboxRouter.post(
  '/:id/retry',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validate({ params: outboxIdParams }),
  audit('UPDATE', 'Outbox'),
  async (req: Request, res: Response) => {
    res.json(await outbox.retry(BigInt(req.params.id as string), tenantContext(req)));
  },
);
