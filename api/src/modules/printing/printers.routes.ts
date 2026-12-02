import { Router } from 'express';
import {
  PRINTER_MANAGE_PERMISSIONS,
  PRINTER_READ_PERMISSIONS,
  createPrinterSchema,
  listPrintersQuerySchema,
  setPrinterActiveSchema,
  updatePrinterSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './printers.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const manage = () => requirePermission(...PRINTER_MANAGE_PERMISSIONS);
const read = () => requirePermission(...PRINTER_READ_PERMISSIONS);

/**
 * /api/v1/printers — receipt printers of the active branch (CMSR-61). Branch-scoped: a printer belongs
 * to one branch. Printers are deactivated, never deleted.
 */
export const printersRouter: Router = Router();
printersRouter.get('/', read(), branchScope, validate({ query: listPrintersQuerySchema }), controller.list);
printersRouter.post('/', manage(), branchScope, validate({ body: createPrinterSchema }), audit('CREATE', 'Printer'), controller.create);
printersRouter.put(
  '/:id',
  manage(),
  branchScope,
  validate({ params: idParams, body: updatePrinterSchema }),
  audit('UPDATE', 'Printer'),
  controller.update,
);
printersRouter.patch(
  '/:id/active',
  manage(),
  branchScope,
  validate({ params: idParams, body: setPrinterActiveSchema }),
  audit('UPDATE', 'Printer'),
  controller.setActive,
);
printersRouter.post(
  '/:id/test',
  manage(),
  branchScope,
  validate({ params: idParams }),
  audit('EXPORT', 'Printer'),
  controller.test,
);
