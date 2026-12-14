import { Router } from 'express';
import { PERMISSIONS, tinResetSchema } from '@cmsr/shared';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './serviceMode.controller.js';

/** /api/v1/service — service-mode operations (CMSR-21). Admin + settings.manage; the reset also needs SERVICE_MODE_ENABLED. */
export const serviceRouter: Router = Router();
serviceRouter.get('/status', requirePermission(PERMISSIONS.SETTINGS_MANAGE), controller.status);
// The service writes the TIN_RESET audit row itself (inside the wipe transaction), so no audit() middleware is added.
serviceRouter.post('/tin-reset', requirePermission(PERMISSIONS.SETTINGS_MANAGE), validate({ body: tinResetSchema }), controller.tinReset);
