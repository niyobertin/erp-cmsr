import { Router } from 'express';
import {
  PERMISSIONS,
  createSaleSchema,
  listTrainingInvoicesQuerySchema,
  refundSaleSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { idempotency } from '../../middleware/idempotency.js';
import { requireInitializedDevice } from '../../middleware/requireInitializedDevice.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { requireVsdcAvailable } from '../../middleware/requireVsdcAvailable.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './training.controller.js';

export const trainingSalesRouter: Router = Router();

trainingSalesRouter.post(
  '/invoices',
  requirePermission(PERMISSIONS.SALES_TRAINING),
  branchScope,
  requireInitializedDevice,
  requireVsdcAvailable,
  validate({ body: createSaleSchema }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.create,
);

trainingSalesRouter.post(
  '/invoices/:id/refund',
  requirePermission(PERMISSIONS.SALES_TRAINING),
  branchScope,
  requireInitializedDevice,
  requireVsdcAvailable,
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: refundSaleSchema,
  }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.refund,
);

trainingSalesRouter.get(
  '/invoices',
  requirePermission(PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW),
  branchScope,
  validate({ query: listTrainingInvoicesQuerySchema }),
  controller.list,
);
