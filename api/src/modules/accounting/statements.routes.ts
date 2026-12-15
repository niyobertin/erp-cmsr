import { Router } from 'express';
import { FINANCE_READ_PERMISSIONS, FINANCE_WRITE_PERMISSIONS, balanceSheetQuerySchema, periodParamsSchema, profitLossQuerySchema, trialBalanceQuerySchema } from '@cmsr/shared';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './statements.controller.js';

const read = () => requirePermission(...FINANCE_READ_PERMISSIONS);

/** /api/v1/accounting (CMSR-73): financial statements and the month-end close. */
export const statementsRouter: Router = Router();
statementsRouter.get('/trial-balance', read(), validate({ query: trialBalanceQuerySchema }), controller.trialBalance);
statementsRouter.get('/profit-loss', read(), validate({ query: profitLossQuerySchema }), controller.profitLoss);
statementsRouter.get('/balance-sheet', read(), validate({ query: balanceSheetQuerySchema }), controller.balanceSheet);
statementsRouter.get('/periods', read(), controller.listPeriods);
statementsRouter.post('/periods/:period/close', requirePermission(...FINANCE_WRITE_PERMISSIONS), validate({ params: periodParamsSchema }), audit('UPDATE', 'FiscalPeriod'), controller.closePeriod);
