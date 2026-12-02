import { Router } from 'express';
import {
  PERMISSIONS,
  ITEM_MANAGE_PERMISSIONS,
  ITEM_READ_PERMISSIONS,
  createItemSchema,
  replaceComponentsSchema,
  itemLookupQuerySchema,
  listItemsQuerySchema,
  setItemActiveSchema,
  updateItemSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './items.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const manage = () => requirePermission(...ITEM_MANAGE_PERMISSIONS);
const read = () => requirePermission(...ITEM_READ_PERMISSIONS);

/**
 * /api/v1/items — item catalogue (CMSR-34). The itemCd is generated on create and never edited.
 * Items are company data (no branch scope); they are deactivated, never deleted (no DELETE route).
 * Every create / update / (de)activation queues /items/saveItems in the outbox (CMSR-35).
 */
export const itemsRouter: Router = Router();
itemsRouter.post(
  '/restore-from-rra',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  audit('UPDATE', 'Item'),
  controller.restoreFromRra,
);
itemsRouter.post('/resync-failed', manage(), audit('UPDATE', 'Item'), controller.resyncFailed);
itemsRouter.get(
  '/lookup',
  requirePermission(PERMISSIONS.SALES_CREATE, PERMISSIONS.ITEMS_MANAGE),
  branchScope,
  validate({ query: itemLookupQuerySchema }),
  controller.lookup,
);
itemsRouter.get('/', read(), validate({ query: listItemsQuerySchema }), controller.list);
itemsRouter.get('/:id', read(), validate({ params: idParams }), controller.get);
itemsRouter.get('/:id/stock', read(), validate({ params: idParams }), controller.stock);
itemsRouter.post(
  '/',
  manage(),
  validate({ body: createItemSchema }),
  audit('CREATE', 'Item'),
  controller.create,
);
itemsRouter.put(
  '/:id',
  manage(),
  validate({ params: idParams, body: updateItemSchema }),
  audit('UPDATE', 'Item'),
  controller.update,
);
itemsRouter.patch(
  '/:id/active',
  manage(),
  validate({ params: idParams, body: setItemActiveSchema }),
  audit('UPDATE', 'Item'),
  controller.setActive,
);
itemsRouter.post(
  '/:id/resync',
  manage(),
  validate({ params: idParams }),
  audit('UPDATE', 'Item'),
  controller.resync,
);
itemsRouter.get('/:id/components', read(), validate({ params: idParams }), controller.components);
itemsRouter.get('/:id/bom-cost', read(), validate({ params: idParams }), controller.components);
itemsRouter.put(
  '/:id/components',
  manage(),
  validate({ params: idParams, body: replaceComponentsSchema }),
  audit('UPDATE', 'ItemComponent'),
  controller.replaceComponents,
);
