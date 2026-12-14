import { PERMISSIONS, VSDC_STATUSES } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const vsdcHealthSchema = registry.register(
  'VsdcHealth',
  z.object({
    deviceId: z.string().uuid(),
    branchId: z.string().uuid(),
    status: z.enum(VSDC_STATUSES).openapi({
      description: 'OK; DEGRADED after 1–2 consecutive failed checks; BLOCKED after 3, or when the last success is over 3 minutes old',
    }),
    lastOkAt: z.string().datetime().nullable().openapi({ description: 'Last successful check (Device.lastHealthOkAt)' }),
    failures: z.number().int().openapi({ description: 'Consecutive failed checks' }),
    since: z.string().datetime().nullable().openapi({ description: 'When the current status started' }),
    checkedAt: z.string().datetime().nullable(),
    lastRraContactAt: z.string().datetime().nullable().optional().openapi({ description: 'CMSR-33: when the VSDC host last reached RRA' }),
    hoursSinceRraContact: z.number().nullable().optional(),
    offlineWarning: z.boolean().optional().openapi({ description: 'True from 20 h without RRA contact (and while blocked)' }),
    hoursUntilBlock: z.number().nullable().optional().openapi({ description: 'Hours left before the 24-hour rule blocks sales' }),
    salesBlockedReason: z.string().nullable().optional().openapi({ description: 'RRA_OFFLINE_24H while blocked; receipt routes answer 423 VSDC_OFFLINE_LIMIT until RRA answers again' }),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/vsdc/health',
  tag: 'Devices',
  summary: 'VSDC status of a device',
  description: [
    'The worker pings each initialized device every 60 s (`/code/selectCodes`, 5 s timeout). While the status is BLOCKED, receipt routes answer 423 `VSDC_BLOCKED`.',
    'Without `deviceId`, returns the initialized device of the active branch (`x-branch-id` or the token branch).',
    'Live changes are pushed over socket.io: namespace `/events` (auth `{ token }`), event `vsdc.status`, one room per assigned branch.',
  ].join('\n\n'),
  access: [PERMISSIONS.SALES_CREATE, PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW],
  query: z.object({ deviceId: z.string().uuid().optional().openapi({ description: 'Defaults to the active branch device' }) }),
  responses: {
    200: { description: 'Current status', schema: vsdcHealthSchema },
    403: { description: 'Missing permission (FORBIDDEN) or branch not assigned (BRANCH_FORBIDDEN)' },
    404: { description: 'Unknown device, or the branch has no initialized device (DEVICE_NOT_FOUND)' },
  },
});
