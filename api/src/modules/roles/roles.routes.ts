import { Router } from 'express';
import { PERMISSIONS, createRoleSchema, updateRoleSchema } from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './roles.controller.js';

const idParams = z.object({ id: z.string().uuid() });

export const rolesRouter: Router = Router();
rolesRouter.get('/', requirePermission(PERMISSIONS.SETTINGS_MANAGE), controller.list);
rolesRouter.post(
  '/',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validate({ body: createRoleSchema }),
  audit('CREATE', 'Role'),
  controller.create,
);
rolesRouter.put(
  '/:id',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validate({ params: idParams, body: updateRoleSchema }),
  audit('UPDATE', 'Role'),
  controller.update,
);

export const permissionsRouter: Router = Router();
permissionsRouter.get('/', requirePermission(PERMISSIONS.SETTINGS_MANAGE), controller.listPermissions);
