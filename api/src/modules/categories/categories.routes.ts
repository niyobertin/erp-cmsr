import { Router } from 'express';
import {
  ITEM_MANAGE_PERMISSIONS,
  ITEM_READ_PERMISSIONS,
  createCategorySchema,
  listCategoriesQuerySchema,
  setCategoryActiveSchema,
  updateCategorySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './categories.controller.js';

const idParams = z.object({ id: z.string().uuid() });

/** /api/v1/categories — item category tree (CMSR-36). Company data, read like the item catalogue. */
export const categoriesRouter: Router = Router();
categoriesRouter.get('/', requirePermission(...ITEM_READ_PERMISSIONS), validate({ query: listCategoriesQuerySchema }), controller.list);
categoriesRouter.post('/', requirePermission(...ITEM_MANAGE_PERMISSIONS), validate({ body: createCategorySchema }), audit('CREATE', 'Category'), controller.create);
categoriesRouter.put(
  '/:id',
  requirePermission(...ITEM_MANAGE_PERMISSIONS),
  validate({ params: idParams, body: updateCategorySchema }),
  audit('UPDATE', 'Category'),
  controller.update,
);
categoriesRouter.patch(
  '/:id/active',
  requirePermission(...ITEM_MANAGE_PERMISSIONS),
  validate({ params: idParams, body: setCategoryActiveSchema }),
  audit('UPDATE', 'Category'),
  controller.setActive,
);
