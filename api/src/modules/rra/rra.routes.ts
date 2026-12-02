import { Router } from 'express';
import { PERMISSIONS, PERMISSION_CODES, listRraCodesQuerySchema, searchItemClassesQuerySchema } from '@cmsr/shared';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './rra.controller.js';

/**
 * /api/v1/rra — RRA master data (CMSR-25 codes, CMSR-26 item classifications). The lists are national
 * RRA data, the same for every company; any signed-in role may read them for its dropdowns.
 */
export const rraRouter: Router = Router();

const anyRole = () => requirePermission(...PERMISSION_CODES);
const settingsRead = () => requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW);

rraRouter.get('/codes', anyRole(), validate({ query: listRraCodesQuerySchema }), controller.listCodes);
rraRouter.get('/code-classes', settingsRead(), controller.listCodeClasses);
rraRouter.get('/item-classes', anyRole(), validate({ query: searchItemClassesQuerySchema }), controller.searchItemClasses);
rraRouter.get('/sync', settingsRead(), controller.listSyncStates);
rraRouter.post('/sync/codes', requirePermission(PERMISSIONS.SETTINGS_MANAGE), audit('UPDATE', 'SyncState'), controller.syncNow('codes'));
rraRouter.post('/sync/item-classes', requirePermission(PERMISSIONS.SETTINGS_MANAGE), audit('UPDATE', 'SyncState'), controller.syncNow('itemClasses'));
