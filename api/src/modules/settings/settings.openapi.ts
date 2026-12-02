import { PERMISSIONS, PERMISSION_CODES, SETTING_KEYS, updateSettingSchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Settings';

const settingsSchema = registry.register(
  'Settings',
  z.object({
    softwareVersion: z.string().openapi({ example: '1.0.0', description: 'Software version printed on receipts' }),
    receiptWidth: z.union([z.literal(58), z.literal(80)]).openapi({ example: 80, description: 'Receipt printer width in mm' }),
    defaultWarehouseId: z.string().nullable().openapi({ description: 'Default warehouse for stock operations' }),
  }),
);

const taxRateSchema = registry.register(
  'TaxRate',
  z.object({
    code: z.string().openapi({ example: 'B' }),
    name: z.string().openapi({ example: 'B-18.00%' }),
    rate: z.string().openapi({ example: '18.00', description: 'Percentage with 2 decimals (string, no floats)' }),
    sortOrder: z.number().int(),
    active: z.boolean(),
    source: z.enum(['SEED', 'RRA']).openapi({ description: 'SEED until the RRA code sync (class 04) replaces it' }),
  }),
);

const versionSchema = registry.register(
  'Version',
  z.object({
    cisName: z.string().openapi({ example: 'ERP-CMSR' }),
    cisVersion: z.string().openapi({ example: '1.0.0' }),
    softwareVersion: z.string().openapi({ example: '1.0.0' }),
    buildHash: z.string().openapi({ example: 'dev' }),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/settings',
  tag,
  summary: 'Get all settings',
  description: 'Every known key with its stored value, or its default when none is stored.',
  access: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW],
  responses: { 200: { description: 'Settings', schema: z.object({ data: settingsSchema }) } },
});

documentRoute({
  method: 'put',
  path: '/api/v1/settings/:key',
  tag,
  summary: 'Change one setting',
  description: 'The value is validated for its key (e.g. receiptWidth is 58 or 80). `reason` is required and stored in the audit log (SETTING_CHANGE).',
  access: [PERMISSIONS.SETTINGS_MANAGE],
  params: z.object({ key: z.enum(SETTING_KEYS) }),
  body: registry.register('UpdateSettingRequest', updateSettingSchema.extend({ value: z.unknown().openapi({ example: 58 }) })),
  responses: {
    200: { description: 'Setting saved', schema: z.object({ key: z.enum(SETTING_KEYS), value: z.unknown() }) },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/tax-rates',
  tag,
  summary: 'List tax types A-D',
  description: 'Read-only. Rates come from RRA codes (class 04); seed values are used until the code sync runs.',
  access: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW, PERMISSIONS.REPORTS_ALL],
  responses: { 200: { description: 'Tax rates', schema: z.object({ data: z.array(taxRateSchema) }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/version',
  tag: 'System',
  summary: 'CIS name and version',
  description: 'Shown in the About dialog; must match what receipts print. Any role may read it.',
  access: PERMISSION_CODES,
  responses: { 200: { description: 'Version information', schema: versionSchema } },
});
