import { Router } from 'express';
import { IMPORT_READ_PERMISSIONS, IMPORT_WRITE_PERMISSIONS, listImportsQuerySchema, syncImportsSchema } from '@cmsr/shared';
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
importsRouter.get('/:id', requirePermission(...IMPORT_READ_PERMISSIONS), branchScope, validate({ params: idParams }), controller.get);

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
