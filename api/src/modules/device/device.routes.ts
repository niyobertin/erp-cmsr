import { Router } from 'express';
import { PERMISSIONS, createDeviceSchema, updateDeviceSchema } from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './device.controller.js';

const idParams = z.object({ id: z.string().uuid() });
const manage = requirePermission(PERMISSIONS.SETTINGS_MANAGE);
const read = () => requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW);

/** /api/v1/devices — device details and VSDC initialization (CMSR-19, CMSR-29). */
export const deviceRouter: Router = Router();
deviceRouter.get('/:id', read(), validate({ params: idParams }), controller.get);
deviceRouter.put('/:id', manage, validate({ params: idParams, body: updateDeviceSchema }), audit('UPDATE', 'Device'), controller.update);
deviceRouter.post('/:id/initialize', manage, validate({ params: idParams }), audit('UPDATE', 'Device'), controller.initialize);

/** /api/v1/branches/:id/devices — the devices of one branch. */
export const branchDeviceRouter: Router = Router();
branchDeviceRouter.get('/:id/devices', read(), validate({ params: idParams }), controller.listForBranch);
branchDeviceRouter.post(
  '/:id/devices',
  manage,
  validate({ params: idParams, body: createDeviceSchema }),
  audit('CREATE', 'Device'),
  controller.create,
);
