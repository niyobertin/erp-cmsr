import { Router } from 'express';
import {
  SALES_ORDER_READ_PERMISSIONS,
  SALES_ORDER_WRITE_PERMISSIONS,
  invoiceSalesOrderSchema,
  listSalesOrdersQuerySchema,
  salesOrderSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { idempotency } from '../../middleware/idempotency.js';
import { requireInitializedDevice } from '../../middleware/requireInitializedDevice.js';
import { requireOpenShift } from '../../middleware/requireOpenShift.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { requireVsdcAvailable } from '../../middleware/requireVsdcAvailable.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './salesOrders.controller.js';

const write = () => requirePermission(...SALES_ORDER_WRITE_PERMISSIONS);
const read = () => requirePermission(...SALES_ORDER_READ_PERMISSIONS);
const idParams = z.object({ id: z.string().uuid() });

/**
 * /api/v1/sales-orders (CMSR-55). Orders are not fiscal documents (no VSDC call, no stock reservation);
 * only POST /:id/invoice signs, through the normal sale service. The service records its own audit rows.
 */
export const salesOrdersRouter: Router = Router();
salesOrdersRouter.get('/', read(), branchScope, validate({ query: listSalesOrdersQuerySchema }), controller.list);
salesOrdersRouter.post('/', write(), branchScope, validate({ body: salesOrderSchema }), audit('CREATE', 'SalesOrder'), controller.create);
salesOrdersRouter.get('/:id', read(), branchScope, validate({ params: idParams }), controller.get);
salesOrdersRouter.put(
  '/:id',
  write(),
  branchScope,
  validate({ params: idParams, body: salesOrderSchema }),
  audit('UPDATE', 'SalesOrder'),
  controller.update,
);
salesOrdersRouter.post('/:id/confirm', write(), branchScope, validate({ params: idParams }), audit('UPDATE', 'SalesOrder'), controller.confirm);
salesOrdersRouter.post('/:id/cancel', write(), branchScope, validate({ params: idParams }), audit('CANCEL', 'SalesOrder'), controller.cancel);
salesOrdersRouter.post(
  '/:id/invoice',
  write(),
  branchScope,
  requireInitializedDevice,
  requireVsdcAvailable,
  requireOpenShift,
  validate({ params: idParams, body: invoiceSalesOrderSchema }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.invoice,
);
