import { Router } from 'express';
import {
  INVOICE_READ_PERMISSIONS,
  PERMISSIONS,
  convertProformaQuerySchema,
  convertProformaSchema,
  createProformaSchema,
  emailProformaSchema,
  listProformasQuerySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { idempotency } from '../../middleware/idempotency.js';
import { requireInitializedDevice } from '../../middleware/requireInitializedDevice.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { requireVsdcAvailable } from '../../middleware/requireVsdcAvailable.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './proforma.controller.js';

export const proformaRouter: Router = Router();

proformaRouter.post(
  '/',
  requirePermission(PERMISSIONS.SALES_CREATE),
  branchScope,
  requireInitializedDevice,
  requireVsdcAvailable,
  validate({ body: createProformaSchema }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.create,
);
proformaRouter.get(
  '/',
  requirePermission(...INVOICE_READ_PERMISSIONS),
  branchScope,
  validate({ query: listProformasQuerySchema }),
  controller.list,
);
proformaRouter.get(
  '/:id',
  requirePermission(...INVOICE_READ_PERMISSIONS),
  branchScope,
  validate({ params: z.object({ id: z.string().uuid() }) }),
  controller.get,
);
proformaRouter.get(
  '/:id/pdf',
  requirePermission(...INVOICE_READ_PERMISSIONS),
  branchScope,
  validate({ params: z.object({ id: z.string().uuid() }) }),
  audit('EXPORT', 'SalesInvoice'),
  controller.pdf,
);
proformaRouter.post(
  '/:id/email',
  requirePermission(PERMISSIONS.SALES_CREATE),
  branchScope,
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: emailProformaSchema,
  }),
  audit('EXPORT', 'SalesInvoice'),
  controller.email,
);
proformaRouter.post(
  '/:id/convert',
  requirePermission(PERMISSIONS.SALES_CREATE),
  branchScope,
  requireInitializedDevice,
  requireVsdcAvailable,
  validate({
    params: z.object({ id: z.string().uuid() }),
    query: convertProformaQuerySchema,
    body: convertProformaSchema,
  }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.convert,
);
