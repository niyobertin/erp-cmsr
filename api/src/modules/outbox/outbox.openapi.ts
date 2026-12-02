import { OUTBOX_STATUSES, PERMISSIONS } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'VSDC outbox';

const outboxRowSchema = registry.register(
  'OutboxRow',
  z.object({
    id: z.string().openapi({ example: '42', description: 'Sending order (BigInt as a string)' }),
    deviceId: z.string().uuid(),
    branchId: z.string().uuid(),
    endpoint: z.string().openapi({ example: '/items/saveItems' }),
    payload: z.unknown().openapi({ description: 'Request body without tin/bhfId' }),
    dependsOn: z.string().nullable().openapi({ description: 'Row that must be SENT first' }),
    status: z.enum(OUTBOX_STATUSES),
    attempts: z.number().int(),
    lastError: z.string().nullable().openapi({ description: 'Plain-language reason of the last failure' }),
    lastResultCd: z.string().nullable(),
    nextTryAt: z.string().datetime().nullable(),
    sourceType: z.string().openapi({ example: 'Item' }),
    sourceId: z.string(),
    createdAt: z.string().datetime(),
    sentAt: z.string().datetime().nullable(),
  }),
);

const countsSchema = z.object(Object.fromEntries(OUTBOX_STATUSES.map((status) => [status, z.number().int()])) as Record<(typeof OUTBOX_STATUSES)[number], z.ZodNumber>);

documentRoute({
  method: 'get',
  path: '/api/v1/vsdc/outbox',
  tag,
  summary: 'RRA sync queue',
  description: [
    'VSDC writes waiting for, or done by, the worker, for your company. PENDING/FAILED are listed in sending order, SENT/DEAD newest first. `counts` gives the number of rows per status (sidebar badge).',
    'The worker sends rows per device in strict id order, honours `dependsOn`, and retries with back-off 10 s, 30 s, 2 min, 10 min, 30 min, then hourly. After OUTBOX_MAX_ATTEMPTS (default 20), or at once on result 910–912, a row becomes DEAD and managers get the socket event `outbox.dead`.',
  ].join('\n\n'),
  access: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW],
  query: z.object({
    status: z.enum(OUTBOX_STATUSES).optional(),
    sourceType: z.string().optional(),
    page: z.coerce.number().int().optional(),
    pageSize: z.coerce.number().int().optional().openapi({ description: '1–100, default 25' }),
  }),
  responses: {
    200: {
      description: 'Page of rows',
      schema: z.object({ data: z.array(outboxRowSchema), page: z.number().int(), pageSize: z.number().int(), total: z.number().int(), counts: countsSchema }),
    },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/vsdc/outbox/:id/retry',
  tag,
  summary: 'Retry a FAILED or DEAD row',
  description: 'Puts the row back to PENDING with a fresh attempt budget, due now; the worker sends it on its next tick (≤ 10 s), still in id order. Audited (Outbox).',
  access: [PERMISSIONS.SETTINGS_MANAGE],
  params: z.object({ id: z.string().openapi({ example: '42' }) }),
  responses: {
    200: { description: 'The row, now PENDING', schema: outboxRowSchema },
    404: { description: 'No such row in your company (OUTBOX_NOT_FOUND)' },
    409: { description: 'Already SENT (OUTBOX_ALREADY_SENT) or already PENDING (OUTBOX_ALREADY_PENDING)' },
  },
});
