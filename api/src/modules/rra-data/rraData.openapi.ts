import { COMPANY_SYNC_KINDS, PERMISSIONS, PERMISSION_CODES } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'RRA notices and branches';

const noticeSchema = registry.register(
  'RraNotice',
  z.object({
    noticeNo: z.number().int().openapi({ example: 42 }),
    title: z.string().openapi({ example: 'Notice Test' }),
    content: z.string().openapi({ description: 'cont' }),
    detailUrl: z.string().nullable().openapi({ description: 'dtlUrl: the notice on the RRA site' }),
    registrarName: z.string().nullable().openapi({ description: 'regrNm', example: 'Administrator' }),
    registeredAt: z.string().datetime().openapi({ description: 'regDt (yyyyMMddHHmmss, Africa/Kigali) as UTC' }),
    readAt: z.string().datetime().nullable().openapi({ description: 'When a user of the company opened it; null = unread' }),
  }),
);

const companySyncResultSchema = registry.register(
  'RraCompanySyncResult',
  z.object({
    kind: z.enum(COMPANY_SYNC_KINDS),
    resultCd: z.string().openapi({ example: '000' }),
    message: z.string(),
    upserted: z.number().int().openapi({ description: 'Rows inserted or updated' }),
    created: z.number().int().openapi({ description: 'New notices, or branches RRA listed that did not exist locally' }),
    mismatches: z.number().int().optional().openapi({ description: 'Branches only: local branches flagged rraMismatch after the run' }),
    lastReqDt: z.string(),
  }),
);

const companySyncStateSchema = registry.register(
  'RraCompanySyncState',
  z.object({
    kind: z.enum(COMPANY_SYNC_KINDS),
    lastReqDt: z.string().openapi({ example: '20261201020000' }),
    lastSyncAt: z.string().datetime().nullable(),
    lastResultCd: z.string().nullable(),
    lastResultMsg: z.string().nullable(),
  }),
);

const syncResponses = {
  200: { description: 'Synced (000), or nothing new (001)', schema: companySyncResultSchema },
  423: { description: 'The company has no initialized device (DEVICE_NOT_INITIALIZED)' },
  503: { description: 'The VSDC did not answer (VSDC_UNAVAILABLE)' },
  422: { description: 'Another VSDC result code: the mapped error, details `rraResultCd` / `rraResultMsg`. lastReqDt is unchanged' },
  502: { description: 'VSDC client-side or unknown result code (mapped error)' },
};

documentRoute({
  method: 'post',
  path: '/api/v1/rra/sync/notices',
  tag,
  summary: 'Download RRA notices now',
  description:
    'Calls `/notices/selectNotices` with the company\'s lastReqDt and upserts notices by noticeNo (a notice sent again keeps its readAt). Each new notice is pushed as the socket event `notice.new`. Audited (SyncState `notices:<companyId>`). The worker runs it hourly.',
  access: [PERMISSIONS.SETTINGS_MANAGE],
  responses: syncResponses,
});

documentRoute({
  method: 'post',
  path: '/api/v1/rra/sync/branches',
  tag,
  summary: 'Bring the branch list in step with RRA',
  description:
    'Calls `/branches/selectBranches` and upserts Branch by bhfId (name, province, district, sector, location, manager). Branches are never deactivated automatically: a branch RRA lists as closed while active here, a head-office flag that disagrees, or a local branch RRA never listed is flagged `rraMismatch`. Audited (SyncState `branches:<companyId>`). The worker runs it hourly.',
  access: [PERMISSIONS.SETTINGS_MANAGE],
  responses: syncResponses,
});

documentRoute({
  method: 'get',
  path: '/api/v1/rra/sync/company',
  tag,
  summary: "Sync state of the company's notices and branch list",
  access: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW],
  responses: { 200: { description: 'One row per kind', schema: z.object({ data: z.array(companySyncStateSchema) }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/rra/notices',
  tag,
  summary: "The company's RRA notices, newest first",
  access: PERMISSION_CODES,
  query: z.object({
    unread: z.enum(['true', 'false']).optional().openapi({ description: 'true = unread only, false = read only' }),
    page: z.number().int().min(1).optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
  }),
  responses: {
    200: {
      description: 'Page of notices plus the unread count',
      schema: z.object({ data: z.array(noticeSchema), page: z.number().int(), pageSize: z.number().int(), total: z.number().int(), unread: z.number().int() }),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/rra/notices/unread-count',
  tag,
  summary: 'Unread notices (top-bar bell)',
  description: 'The back office polls it every 5 minutes as a fallback to the `notice.new` socket event.',
  access: PERMISSION_CODES,
  responses: { 200: { description: 'Unread count', schema: z.object({ unread: z.number().int() }) } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/rra/notices/:noticeNo/read',
  tag,
  summary: 'Mark a notice read',
  description: 'Idempotent: the first readAt is kept. Read state is shared by the company. Audited (Notice) the first time.',
  access: PERMISSION_CODES,
  params: z.object({ noticeNo: z.number().int().openapi({ example: 42 }) }),
  responses: { 200: { description: 'The notice', schema: noticeSchema }, 404: { description: 'NOTICE_NOT_FOUND' } },
});
