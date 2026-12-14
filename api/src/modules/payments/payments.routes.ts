import { Router } from 'express';
import {
  BANK_ACCOUNT_READ_PERMISSIONS,
  BANK_ACCOUNT_WRITE_PERMISSIONS,
  PAYMENT_READ_PERMISSIONS,
  PAYMENT_WRITE_PERMISSIONS,
  bankAccountSchema,
  createPaymentSchema,
  listPaymentsQuerySchema,
  openDocumentsQuerySchema,
  setBankAccountActiveSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { idempotency } from '../../middleware/idempotency.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './payments.controller.js';

const idParams = z.object({ id: z.string().uuid() });

/**
 * /api/v1/payments (CMSR-70): customer receipts and supplier payments. Customers need sales.create, suppliers
 * purchases.manage (checked in the service by party type). The service records its own audit rows.
 */
export const paymentsRouter: Router = Router();
paymentsRouter.post(
  '/',
  requirePermission(...PAYMENT_WRITE_PERMISSIONS),
  branchScope,
  validate({ body: createPaymentSchema }),
  idempotency(),
  audit('CREATE', 'PartyPayment'),
  controller.create,
);
paymentsRouter.get('/', requirePermission(...PAYMENT_READ_PERMISSIONS), validate({ query: listPaymentsQuerySchema }), controller.list);
paymentsRouter.get('/open-documents', requirePermission(...PAYMENT_READ_PERMISSIONS), validate({ query: openDocumentsQuerySchema }), controller.openDocuments);
paymentsRouter.get('/:id', requirePermission(...PAYMENT_READ_PERMISSIONS), validate({ params: idParams }), controller.get);
paymentsRouter.get('/:id/receipt.pdf', requirePermission(...PAYMENT_READ_PERMISSIONS), validate({ params: idParams }), audit('EXPORT', 'PartyPayment'), controller.receipt);

/** /api/v1/bank-accounts: the bank accounts payments are received into / paid from. Deactivated, never deleted. */
export const bankAccountsRouter: Router = Router();
bankAccountsRouter.get('/', requirePermission(...BANK_ACCOUNT_READ_PERMISSIONS), controller.listBankAccounts);
bankAccountsRouter.post('/', requirePermission(...BANK_ACCOUNT_WRITE_PERMISSIONS), validate({ body: bankAccountSchema }), audit('CREATE', 'BankAccount'), controller.createBankAccount);
bankAccountsRouter.put('/:id', requirePermission(...BANK_ACCOUNT_WRITE_PERMISSIONS), validate({ params: idParams, body: bankAccountSchema }), audit('UPDATE', 'BankAccount'), controller.updateBankAccount);
bankAccountsRouter.patch('/:id/active', requirePermission(...BANK_ACCOUNT_WRITE_PERMISSIONS), validate({ params: idParams, body: setBankAccountActiveSchema }), audit('UPDATE', 'BankAccount'), controller.setBankAccountActive);
