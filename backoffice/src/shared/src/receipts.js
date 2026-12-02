import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';
/** GET /receipts/counters: X/Z report users (reports.xz), settings managers and the Auditor. */
export const RECEIPT_COUNTER_PERMISSIONS = [PERMISSIONS.REPORTS_XZ, PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW];
export const receiptCountersQuerySchema = z.object({ deviceId: z.string({ required_error: 'deviceId is required' }).uuid() });
//# sourceMappingURL=receipts.js.map