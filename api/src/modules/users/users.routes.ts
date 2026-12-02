import { Router } from 'express';
import { PERMISSIONS, createUserSchema, listUsersQuerySchema, setPinSchema, updateUserSchema } from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './users.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const manage = requirePermission(PERMISSIONS.USERS_MANAGE);
const read = () => requirePermission(PERMISSIONS.USERS_MANAGE, PERMISSIONS.AUDIT_VIEW);

/**
 * /api/v1/users — user accounts, roles and branch assignments (CMSR-24). Users are deactivated,
 * never deleted. Every create, update and password reset queues /branches/saveBrancheUsers in the
 * outbox in the same transaction (users.sync.ts).
 */
export const usersRouter: Router = Router();
usersRouter.get('/', read(), validate({ query: listUsersQuerySchema }), controller.list);
usersRouter.get('/options', read(), controller.options);
usersRouter.get('/:id', read(), validate({ params: idParams }), controller.get);
usersRouter.post('/', manage, validate({ body: createUserSchema }), audit('CREATE', 'User'), controller.create);
usersRouter.put('/:id', manage, validate({ params: idParams, body: updateUserSchema }), audit('UPDATE', 'User'), controller.update);
usersRouter.post('/:id/reset-password', manage, validate({ params: idParams }), audit('UPDATE', 'User'), controller.resetPassword);
usersRouter.put('/:id/pin', manage, validate({ params: idParams, body: setPinSchema }), audit('UPDATE', 'User'), controller.setPin);
