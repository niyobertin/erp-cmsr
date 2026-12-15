import { Router } from 'express';
import {
  PERMISSIONS,
  PURCHASE_READ_PERMISSIONS,
  acceptIncomingPurchaseSchema,
  createPurchaseSchema,
  listIncomingPurchasesQuerySchema,
  listPurchasesQuerySchema,
  purchaseReturnSchema,
  rejectIncomingPurchaseSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { idempotency } from '../../middleware/idempotency.js';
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
purchasesRouter.get('/incoming/sync-state', requirePermission(...PURCHASE_READ_PERMISSIONS), branchScope, controller.incomingPullStatus);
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

/* ---------- Purchases and returns (CMSR-63). Declared after /incoming so /:id never shadows it. ---------- */
purchasesRouter.get('/', requirePermission(...PURCHASE_READ_PERMISSIONS), branchScope, validate({ query: listPurchasesQuerySchema }), controller.listPurchases);
purchasesRouter.post(
  '/',
  requirePermission(PERMISSIONS.PURCHASES_MANAGE),
  branchScope,
  validate({ body: createPurchaseSchema }),
  idempotency(),
  audit('CREATE', 'Purchase'),
  controller.createPurchase,
);
purchasesRouter.get('/:id', requirePermission(...PURCHASE_READ_PERMISSIONS), branchScope, validate({ params: idParams }), controller.getPurchase);
purchasesRouter.post(
  '/:id/return',
  requirePermission(PERMISSIONS.PURCHASES_MANAGE),
  branchScope,
  validate({ params: idParams, body: purchaseReturnSchema }),
  idempotency(),
  audit('CREATE', 'Purchase'),
  controller.createReturn,
);
