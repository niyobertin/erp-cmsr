import { PERMISSIONS, tinResetSchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Service mode';
const manage = [PERMISSIONS.SETTINGS_MANAGE] as const;

documentRoute({
  method: 'get',
  path: '/api/v1/service/status',
  tag,
  summary: 'Service-mode status',
  description: 'Whether SERVICE_MODE_ENABLED is on, the current TIN and the text that must be typed to confirm a reset.',
  access: manage,
  responses: {
    200: {
      description: 'Status',
      schema: z.object({ enabled: z.boolean(), currentTin: z.string().nullable(), confirmText: z.string().nullable().openapi({ example: 'RESET 999991130' }) }),
    },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/service/tin-reset',
  tag,
  summary: 'Change the company TIN (service reset)',
  description:
    'Admin only. Writes an encrypted pg_dump to BACKUP_DIR, wipes all business data of the previous TIN, restarts counters from 1, sets the new TIN and marks every device uninitialized. Audited as TIN_RESET (the audit log is not wiped).',
  access: manage,
  body: registry.register('TinResetRequest', tinResetSchema),
  responses: {
    200: {
      description: 'Reset done',
      schema: z.object({ previousTin: z.string(), newTin: z.string(), backupFile: z.string(), wipedTables: z.number().int() }),
    },
    400: { description: 'Validation error, or CONFIRMATION_MISMATCH when confirmText is not "RESET <current TIN>"' },
    403: { description: 'Not an Admin (ADMIN_REQUIRED) or SERVICE_MODE_DISABLED' },
    409: { description: 'TIN_TAKEN or MULTIPLE_COMPANIES' },
    422: { description: 'TIN_UNCHANGED' },
    500: { description: 'BACKUP_FAILED — nothing was changed' },
  },
});
