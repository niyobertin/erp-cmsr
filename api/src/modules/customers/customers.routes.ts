import { Router } from 'express';
import {
  CUSTOMER_ACTIVE_PERMISSIONS,
  CUSTOMER_READ_PERMISSIONS,
  CUSTOMER_WRITE_PERMISSIONS,
  STATEMENT_READ_PERMISSIONS,
  statementQuerySchema,
  TAXPAYER_LOOKUP_PERMISSIONS,
  createCustomerSchema,
  listCustomersQuerySchema,
  setCustomerActiveSchema,
  taxpayerParamsSchema,
  updateCustomerSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './customers.controller.js';

const idParams = z.object({ id: z.string().uuid() });

/**
 * /api/v1/customers — customer master (CMSR-38). Company data (no branch scope). A TIN is checked with
 * RRA when set or changed; every change of a customer with a TIN queues /branches/saveBrancheCustomers
 * in the outbox (RRA #62). Customers are deactivated, never deleted (no DELETE route).
 */
export const customersRouter: Router = Router();
customersRouter.get('/', requirePermission(...CUSTOMER_READ_PERMISSIONS), validate({ query: listCustomersQuerySchema }), controller.list);
customersRouter.get('/:id', requirePermission(...CUSTOMER_READ_PERMISSIONS), validate({ params: idParams }), controller.get);
// CMSR-40: credit summary and statement. The till and the wholesale screen read the credit; reports and the Auditor read statements.
customersRouter.get('/:id/credit', requirePermission(...STATEMENT_READ_PERMISSIONS), validate({ params: idParams }), controller.credit);
customersRouter.get('/:id/statement', requirePermission(...STATEMENT_READ_PERMISSIONS), validate({ params: idParams, query: statementQuerySchema }), controller.statement);
customersRouter.get(
  '/:id/statement.pdf',
  requirePermission(...STATEMENT_READ_PERMISSIONS),
  validate({ params: idParams, query: statementQuerySchema }),
  audit('EXPORT', 'Customer'),
  controller.statementPdf,
);
customersRouter.post('/', requirePermission(...CUSTOMER_WRITE_PERMISSIONS), validate({ body: createCustomerSchema }), audit('CREATE', 'Customer'), controller.create);
customersRouter.put(
  '/:id',
  requirePermission(...CUSTOMER_WRITE_PERMISSIONS),
  validate({ params: idParams, body: updateCustomerSchema }),
  audit('UPDATE', 'Customer'),
  controller.update,
);
customersRouter.patch(
  '/:id/active',
  requirePermission(...CUSTOMER_ACTIVE_PERMISSIONS),
  validate({ params: idParams, body: setCustomerActiveSchema }),
  audit('UPDATE', 'Customer'),
  controller.setActive,
);

/** /api/v1/rra/taxpayers — RRA taxpayer lookup by TIN (/customers/selectCustomer). */
export const taxpayersRouter: Router = Router();
taxpayersRouter.get('/:tin', requirePermission(...TAXPAYER_LOOKUP_PERMISSIONS), validate({ params: taxpayerParamsSchema }), controller.taxpayer);
