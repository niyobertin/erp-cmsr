import { CODE_CLASSES, ITEM_CLASS_SEARCH_LIMIT, PERMISSIONS, PERMISSION_CODES, SYNC_KINDS } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'RRA data';

const rraCodeSchema = registry.register(
  'RraCode',
  z.object({
    cls: z.string().openapi({ example: CODE_CLASSES.TAX_TYPE }),
    cd: z.string().openapi({ example: 'B' }),
    name: z.string().openapi({ example: 'B-18.00%' }),
    description: z.string().nullable(),
    sortOrder: z.number().int(),
    userDfnCd1: z.string().nullable().openapi({ description: 'Class-specific value, e.g. the tax rate for class 04', example: '18' }),
    userDfnCd2: z.string().nullable(),
    userDfnCd3: z.string().nullable(),
    active: z.boolean().openapi({ description: "useYn = 'Y'" }),
  }),
);

const codeClassSchema = registry.register(
  'RraCodeClass',
  z.object({ cls: z.string(), name: z.string(), description: z.string().nullable(), active: z.boolean(), codeCount: z.number().int() }),
);

const syncStateSchema = registry.register(
  'RraSyncState',
  z.object({
    kind: z.enum(SYNC_KINDS),
    lastReqDt: z.string().openapi({ example: '20261201020000', description: 'yyyyMMddHHmmss sent as lastReqDt on the next sync' }),
    lastSyncAt: z.string().datetime().nullable().openapi({ description: 'Last sync that answered 000 or 001' }),
    lastResultCd: z.string().nullable(),
    lastResultMsg: z.string().nullable().openapi({ description: 'Plain-language result of the last attempt' }),
  }),
);

const syncResultSchema = registry.register(
  'RraSyncResult',
  z.object({
    kind: z.enum(SYNC_KINDS),
    resultCd: z.string().openapi({ example: '000' }),
    message: z.string(),
    upserted: z.number().int(),
    taxRatesUpdated: z.number().int().optional().openapi({ description: 'Codes sync only: TaxRate rows set from class 04 (rate = userDfnCd1)' }),
    lastReqDt: z.string(),
  }),
);

const itemClassSchema = registry.register(
  'ItemClass',
  z.object({
    code: z.string().openapi({ example: '14111400' }),
    name: z.string().openapi({ example: 'Paper products' }),
    level: z.number().int(),
    taxTyCd: z.string().nullable(),
    majorTarget: z.boolean().nullable(),
    active: z.boolean(),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/rra/codes',
  tag,
  summary: 'RRA codes of one class',
  description: 'Synced from `/code/selectCodes`. Sorted by RRA sort order. Answers `Cache-Control: private, max-age=600`. Any signed-in role may read it.',
  access: PERMISSION_CODES,
  query: z.object({
    cls: z.string().openapi({ example: '17', description: 'Code class, see packages/shared/code-classes.ts' }),
    includeInactive: z.enum(['true', 'false']).optional().openapi({ description: "Also return codes RRA turned off (useYn = 'N')" }),
  }),
  responses: { 200: { description: 'Codes', schema: z.object({ data: z.array(rraCodeSchema) }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/rra/code-classes',
  tag,
  summary: 'Synced RRA code classes',
  access: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW],
  responses: { 200: { description: 'Code classes with their code count', schema: z.object({ data: z.array(codeClassSchema) }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/rra/item-classes',
  tag,
  summary: 'Search RRA item classifications',
  description: [
    'Active classes only. Digits search by code prefix (ordered by code); text searches the name by trigram similarity (best match first).',
    'Synced weekly from `/itemClass/selectItemsClass`.',
  ].join('\n\n'),
  access: PERMISSION_CODES,
  query: z.object({
    q: z.string().optional().openapi({ example: 'paper' }),
    level: z.coerce.number().int().optional(),
    limit: z.coerce.number().int().optional().openapi({ example: ITEM_CLASS_SEARCH_LIMIT.default, description: `1–${ITEM_CLASS_SEARCH_LIMIT.max}` }),
  }),
  responses: { 200: { description: 'Matching classes', schema: z.object({ data: z.array(itemClassSchema) }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/rra/sync',
  tag,
  summary: 'State of each RRA sync',
  access: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW],
  responses: { 200: { description: 'One row per sync kind', schema: z.object({ data: z.array(syncStateSchema) }) } },
});

const syncResponses = {
  200: { description: 'Synced (000), or nothing new (001)', schema: syncResultSchema },
  423: { description: 'The company has no initialized device (DEVICE_NOT_INITIALIZED)' },
  503: { description: 'The VSDC did not answer (VSDC_UNAVAILABLE)' },
  422: { description: 'Another VSDC result code: the mapped error, details `rraResultCd` / `rraResultMsg`. lastReqDt is unchanged' },
  502: { description: 'VSDC client-side or unknown result code (mapped error)' },
};

documentRoute({
  method: 'post',
  path: '/api/v1/rra/sync/codes',
  tag,
  summary: 'Download RRA codes now',
  description:
    'Calls `/code/selectCodes` with the stored lastReqDt through an initialized device of your company, upserts code classes and codes, and sets TaxRate from class 04 (rate = userDfnCd1). lastReqDt moves forward only on 000/001. Audited (SyncState). The worker also runs it daily at 02:00 and after each device initialization.',
  access: [PERMISSIONS.SETTINGS_MANAGE],
  responses: syncResponses,
});

documentRoute({
  method: 'post',
  path: '/api/v1/rra/sync/item-classes',
  tag,
  summary: 'Download RRA item classifications now',
  description:
    'Calls `/itemClass/selectItemsClass` with the stored lastReqDt and upserts the classes in chunks of 1000. lastReqDt moves forward only on 000/001. Audited (SyncState). The worker also runs it weekly.',
  access: [PERMISSIONS.SETTINGS_MANAGE],
  responses: syncResponses,
});
