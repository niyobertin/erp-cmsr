import { Router, type Request, type Response } from 'express';
import { RECEIPT_COUNTER_PERMISSIONS, receiptCountersQuerySchema } from '@cmsr/shared';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import { tenantContext } from '../../lib/tenant.js';
import { getCounters } from './receipts.service.js';

/** /api/v1/receipts — receipt counters (CMSR-60). Signatures are written only by the sale flow (no routes). */
export const receiptsRouter: Router = Router();
receiptsRouter.get(
  '/counters',
  requirePermission(...RECEIPT_COUNTER_PERMISSIONS),
  validate({ query: receiptCountersQuerySchema }),
  async (req: Request, res: Response) => {
    res.json(await getCounters((req.query as { deviceId: string }).deviceId, tenantContext(req)));
  },
);
