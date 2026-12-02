import { Router } from 'express';
import { PERMISSIONS, PERMISSION_CODES, listNoticesQuerySchema, noticeNoParamSchema } from '@cmsr/shared';
import { audit } from '../../middleware/audit.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './rraData.controller.js';

/**
 * /api/v1/rra — RRA notices inbox and branch list sync (CMSR-27). Notices and branches are requested
 * with the company's TIN and stored per company. Any signed-in user reads the company's notices.
 */
export const rraDataRouter: Router = Router();

const anyRole = () => requirePermission(...PERMISSION_CODES);
const settingsRead = () => requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW);

rraDataRouter.post('/sync/notices', requirePermission(PERMISSIONS.SETTINGS_MANAGE), audit('UPDATE', 'SyncState'), controller.syncNotices);
rraDataRouter.post('/sync/branches', requirePermission(PERMISSIONS.SETTINGS_MANAGE), audit('UPDATE', 'SyncState'), controller.syncBranches);
rraDataRouter.get('/sync/company', settingsRead(), controller.listCompanySyncStates);
rraDataRouter.get('/notices', anyRole(), validate({ query: listNoticesQuerySchema }), controller.listNotices);
rraDataRouter.get('/notices/unread-count', anyRole(), controller.unreadCount);
rraDataRouter.post('/notices/:noticeNo/read', anyRole(), validate({ params: noticeNoParamSchema }), audit('UPDATE', 'Notice'), controller.markRead);
