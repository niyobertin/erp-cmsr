import { Router } from 'express';
import {
  SUPPLIER_READ_PERMISSIONS,
  SUPPLIER_WRITE_PERMISSIONS,
  createSupplierSchema,
  listSuppliersQuerySchema,
  setSupplierActiveSchema,
  supplierItemCdSchema,
  updateSupplierSchema,
  upsertSupplierItemMapSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './suppliers.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const mapParams = idParams.extend({ supplierItemCd: supplierItemCdSchema });
const read = () => requirePermission(...SUPPLIER_READ_PERMISSIONS);
const write = () => requirePermission(...SUPPLIER_WRITE_PERMISSIONS);

/**
 * /api/v1/suppliers — supplier master and supplier → item mapping (CMSR-41). Company data (no branch
 * scope). Suppliers are deactivated, never deleted. The TIN check in the form reuses
 * GET /rra/taxpayers/:tin (CMSR-38).
 */
export const suppliersRouter: Router = Router();
suppliersRouter.get('/', read(), validate({ query: listSuppliersQuerySchema }), controller.list);
suppliersRouter.get('/:id', read(), validate({ params: idParams }), controller.get);
suppliersRouter.post('/', write(), validate({ body: createSupplierSchema }), audit('CREATE', 'Supplier'), controller.create);
suppliersRouter.put('/:id', write(), validate({ params: idParams, body: updateSupplierSchema }), audit('UPDATE', 'Supplier'), controller.update);
suppliersRouter.patch('/:id/active', write(), validate({ params: idParams, body: setSupplierActiveSchema }), audit('UPDATE', 'Supplier'), controller.setActive);
suppliersRouter.get('/:id/item-maps', read(), validate({ params: idParams }), controller.listItemMaps);
suppliersRouter.post(
  '/:id/item-maps',
  write(),
  validate({ params: idParams, body: upsertSupplierItemMapSchema }),
  audit('UPDATE', 'SupplierItemMap'),
  controller.upsertItemMap,
);
suppliersRouter.delete('/:id/item-maps/:supplierItemCd', write(), validate({ params: mapParams }), audit('UPDATE', 'SupplierItemMap'), controller.deleteItemMap);
