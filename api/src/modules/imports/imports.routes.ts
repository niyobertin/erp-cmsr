import { Router } from 'express';
import { IMPORT_READ_PERMISSIONS, IMPORT_WRITE_PERMISSIONS, approveImportSchema, cancelImportSchema, listImportsQuerySchema, mapImportSchema, syncImportsSchema } from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './imports.controller.js';

const idParams = z.object({ id: z.string().uuid() });

/** /api/v1/imports: customs import declarations of the active branch (CMSR-66). Branch data. */
export const importsRouter: Router = Router();
importsRouter.get('/', requirePermission(...IMPORT_READ_PERMISSIONS), branchScope, validate({ query: listImportsQuerySchema }), controller.list);
importsRouter.get('/sync-state', requirePermission(...IMPORT_READ_PERMISSIONS), branchScope, controller.pullStatusOf);
importsRouter.get('/:id', requirePermission(...IMPORT_READ_PERMISSIONS), branchScope, validate({ params: idParams }), controller.get);

// CMSR-67: decide a declaration. The service writes its own audit rows inside the decision's transaction.
const write = () => requirePermission(...IMPORT_WRITE_PERMISSIONS);
importsRouter.post('/:id/map', write(), branchScope, validate({ params: idParams, body: mapImportSchema }), audit('UPDATE', 'ImportItem'), controller.map);
importsRouter.post('/:id/approve', write(), branchScope, validate({ params: idParams, body: approveImportSchema }), audit('UPDATE', 'ImportItem'), controller.approve);
importsRouter.post('/:id/cancel', write(), branchScope, validate({ params: idParams, body: cancelImportSchema }), audit('CANCEL', 'ImportItem'), controller.cancel);

/** /api/v1/rra/sync/imports: pull the declarations from RRA now (optional request date, which must move forward). */
export const importsSyncRouter: Router = Router();
importsSyncRouter.post(
  '/',
  requirePermission(...IMPORT_WRITE_PERMISSIONS),
  branchScope,
  validate({ body: syncImportsSchema }),
  audit('UPDATE', 'SyncState'),
  controller.sync,
);
