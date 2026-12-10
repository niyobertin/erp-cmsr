import { Router } from 'express';
import {
  PERMISSIONS,
  PURCHASE_READ_PERMISSIONS,
  acceptIncomingPurchaseSchema,
  listIncomingPurchasesQuerySchema,
  rejectIncomingPurchaseSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './purchases.controller.js';

const idParams = z.object({ id: z.string().uuid() });

/** /api/v1/purchases — RRA incoming purchases inbox (CMSR-62). Branch data. */
export const purchasesRouter: Router = Router();
purchasesRouter.get(
  '/incoming',
  requirePermission(...PURCHASE_READ_PERMISSIONS),
  branchScope,
  validate({ query: listIncomingPurchasesQuerySchema }),
  controller.listIncoming,
);
purchasesRouter.post(
  '/incoming/sync',
  requirePermission(PERMISSIONS.PURCHASES_MANAGE),
  branchScope,
  audit('UPDATE', 'SyncState'),
  controller.syncIncoming,
);
purchasesRouter.get(
  '/incoming/:id',
  requirePermission(...PURCHASE_READ_PERMISSIONS),
  branchScope,
  validate({ params: idParams }),
  controller.getIncoming,
);
purchasesRouter.post(
  '/incoming/:id/accept',
  requirePermission(PERMISSIONS.PURCHASES_MANAGE),
  branchScope,
  validate({ params: idParams, body: acceptIncomingPurchaseSchema }),
  audit('UPDATE', 'RraIncomingPurchase'),
  controller.acceptIncoming,
);
purchasesRouter.post(
  '/incoming/:id/reject',
  requirePermission(PERMISSIONS.PURCHASES_MANAGE),
  branchScope,
  validate({ params: idParams, body: rejectIncomingPurchaseSchema }),
  audit('UPDATE', 'RraIncomingPurchase'),
  controller.rejectIncoming,
);
