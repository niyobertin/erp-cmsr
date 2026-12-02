import { Router } from 'express';
import { PERMISSIONS, PERMISSION_CODES, settingKeySchema, updateSettingSchema } from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './settings.controller.js';

const read = () => requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW);

/** /api/v1/settings — CIS configuration (CMSR-20). Every change needs a reason (audit SETTING_CHANGE). */
export const settingsRouter: Router = Router();
settingsRouter.get('/', read(), controller.getSettings);
settingsRouter.put(
  '/:key',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validate({ params: z.object({ key: settingKeySchema }), body: updateSettingSchema }),
  audit('SETTING_CHANGE', 'AppSetting'),
  controller.updateSetting,
);

/** /api/v1/tax-rates — read-only; rates come from RRA codes (class 04). */
export const taxRatesRouter: Router = Router();
taxRatesRouter.get('/', requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW, PERMISSIONS.REPORTS_ALL), controller.listTaxRates);

/** /api/v1/version — CIS identity for the About dialog; any role may read it. */
export const versionRouter: Router = Router();
versionRouter.get('/', requirePermission(...PERMISSION_CODES), controller.getVersion);
