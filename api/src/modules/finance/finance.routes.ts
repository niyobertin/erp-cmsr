import express, { Router, type RequestHandler } from 'express';
import {
  EXPENSE_ATTACHMENT_MAX_BYTES,
  EXPENSE_ATTACHMENT_TYPES,
  FINANCE_READ_PERMISSIONS,
  FINANCE_WRITE_PERMISSIONS,
  ageingQuerySchema,
  createExpenseSchema,
  createReconciliationSchema,
  importStatementSchema,
  listExpensesQuerySchema,
  reconciliationQuerySchema,
  saveMatchesSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './finance.controller.js';

/** body-parser's "too large" error becomes the API's own 413. */
const rawFile: RequestHandler = (req, res, next) =>
  express.raw({ type: [...EXPENSE_ATTACHMENT_TYPES], limit: EXPENSE_ATTACHMENT_MAX_BYTES })(req, res, (error?: unknown) => {
    if (error && (error as { type?: string }).type === 'entity.too.large') return next(new AppError(413, 'ATTACHMENT_TOO_LARGE', 'The file is larger than 5 MB'));
    next(error);
  });
const idParams = z.object({ id: z.string().uuid() });
const read = () => requirePermission(...FINANCE_READ_PERMISSIONS);
const write = () => requirePermission(...FINANCE_WRITE_PERMISSIONS);

/** /api/v1/ar and /api/v1/ap (CMSR-72): ageing of what customers owe us and what we owe suppliers. */
export const arRouter: Router = Router();
arRouter.get('/ageing', read(), validate({ query: ageingQuerySchema }), controller.ageingReport('AR'));
export const apRouter: Router = Router();
apRouter.get('/ageing', read(), validate({ query: ageingQuerySchema }), controller.ageingReport('AP'));

/** /api/v1/expenses: expenses paid at once. Journal posting happens in the same transaction. */
export const expensesRouter: Router = Router();
expensesRouter.get('/', read(), validate({ query: listExpensesQuerySchema }), controller.listExpenses);
expensesRouter.post('/', write(), branchScope, validate({ body: createExpenseSchema }), audit('CREATE', 'Expense'), controller.createExpense);
expensesRouter.get('/:id', read(), validate({ params: idParams }), controller.getExpense);
expensesRouter.put(
  '/:id/attachment',
  write(),
  validate({ params: idParams }),
  rawFile,
  audit('UPDATE', 'Expense'),
  controller.attach,
);
expensesRouter.get('/:id/attachment', read(), validate({ params: idParams }), audit('EXPORT', 'Expense'), controller.download);

/** /api/v1/bank/reconciliations: statement lines matched to the ledger lines of the bank account. */
export const bankRouter: Router = Router();
bankRouter.get('/reconciliations', read(), controller.listReconciliations);
bankRouter.post('/reconciliations', write(), validate({ body: createReconciliationSchema }), audit('CREATE', 'BankReconciliation'), controller.createReconciliation);
bankRouter.get('/reconciliations/:id', read(), validate({ params: idParams, query: reconciliationQuerySchema }), controller.getReconciliation);
bankRouter.post('/reconciliations/:id/statement-lines', write(), validate({ params: idParams, body: importStatementSchema }), audit('UPDATE', 'BankReconciliation'), controller.importStatement);
bankRouter.put('/reconciliations/:id/matches', write(), validate({ params: idParams, body: saveMatchesSchema }), audit('UPDATE', 'BankReconciliation'), controller.saveMatches);
bankRouter.post('/reconciliations/:id/close', write(), validate({ params: idParams }), audit('UPDATE', 'BankReconciliation'), controller.closeReconciliation);
