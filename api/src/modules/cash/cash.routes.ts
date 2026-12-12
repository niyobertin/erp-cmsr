import { Router } from 'express';
import {
  CASH_READ_PERMISSIONS,
  PERMISSIONS,
  closeCashShiftSchema,
  createCashMovementSchema,
  listCashMovementsQuerySchema,
  listCashShiftsQuerySchema,
  openCashShiftSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requireInitializedDevice } from '../../middleware/requireInitializedDevice.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './cash.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const read = () => requirePermission(...CASH_READ_PERMISSIONS);

/**
 * /api/v1/cash — cash shifts and cash movements (CMSR-68, CMSR-69). Every route is branch scoped;
 * a shift of another branch answers 404 like a missing one.
 */
export const cashRouter: Router = Router();

cashRouter.get('/shifts/current', read(), branchScope, controller.current);
cashRouter.get('/shifts', read(), branchScope, validate({ query: listCashShiftsQuerySchema }), controller.list);
cashRouter.get('/shifts/:id', read(), branchScope, validate({ params: idParams }), controller.get);
cashRouter.post(
  '/shifts',
  requirePermission(PERMISSIONS.CASH_SHIFT),
  branchScope,
  requireInitializedDevice,
  validate({ body: openCashShiftSchema }),
  audit('CREATE', 'CashShift'),
  controller.open,
);
cashRouter.post(
  '/shifts/:id/close',
  requirePermission(PERMISSIONS.CASH_SHIFT),
  branchScope,
  validate({ params: idParams, body: closeCashShiftSchema }),
  audit('UPDATE', 'CashShift'),
  controller.close,
);

cashRouter.get('/movements', read(), branchScope, validate({ query: listCashMovementsQuerySchema }), controller.listMovements);
cashRouter.post(
  '/movements',
  requirePermission(PERMISSIONS.CASH_MOVEMENT),
  branchScope,
  requireInitializedDevice,
  validate({ body: createCashMovementSchema }),
  audit('CREATE', 'CashMovement'),
  controller.createMovement,
);
