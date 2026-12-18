import { DEVICE_ENVIRONMENTS, PERMISSIONS, createDeviceSchema, updateDeviceSchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Devices';
const manage = [PERMISSIONS.SETTINGS_MANAGE] as const;
const read = [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW] as const;

const deviceSchema = registry.register(
  'Device',
  z.object({
    id: z.string().uuid(),
    branchId: z.string().uuid(),
    branchName: z.string(),
    bhfId: z.string().openapi({ example: '00' }),
    companyId: z.string().uuid(),
    companyName: z.string(),
    tin: z.string().nullable().openapi({ example: '999991130' }),
    deviceSerial: z.string().openapi({ example: 'dvcv1130', description: 'dvcSrlNo approved by RRA' }),
    vsdcBaseUrl: z.string().openapi({ example: 'http://localhost:8089' }),
    environment: z.enum(DEVICE_ENVIRONMENTS),
    initialized: z.boolean().openapi({ description: 'Sales are blocked until the device is initialized' }),
    initializedAt: z.string().datetime().nullable(),
    dvcId: z.string().nullable(),
    sdcId: z.string().nullable().openapi({ example: 'SDC001000001' }),
    mrcNo: z.string().nullable().openapi({ example: 'WIS00001234' }),
    lastSaleInvcNo: z.number().int(),
    lastPchsInvcNo: z.number().int(),
    lastSaleRcptNo: z.number().int(),
    lastRraContactAt: z.string().datetime().nullable().openapi({ description: 'When the VSDC host last reached RRA (any 000/001 answer); CMSR-33 offline watch' }),
    salesBlockedReason: z.string().nullable().openapi({ description: 'RRA_OFFLINE_24H while receipts are blocked by the 24-hour rule' }),
    active: z.boolean(),
    createdAt: z.string().datetime(),
  }),
);

const deviceParams = z.object({ id: z.string().uuid().openapi({ description: 'Device id' }) });
const branchParams = z.object({ id: z.string().uuid().openapi({ description: 'Branch id' }) });

documentRoute({
  method: 'get',
  path: '/api/v1/branches/:id/devices',
  tag,
  summary: "List a branch's devices",
  access: read,
  params: branchParams,
  responses: {
    200: { description: 'Devices, oldest first', schema: z.object({ data: z.array(deviceSchema) }) },
    404: { description: 'BRANCH_NOT_FOUND' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/branches/:id/devices',
  tag,
  summary: 'Register a device for a branch',
  description: 'Creates the device record before VSDC initialization. Audited as CREATE Device.',
  access: manage,
  params: branchParams,
  body: registry.register('CreateDeviceRequest', createDeviceSchema),
  responses: {
    201: { description: 'Device registered (not initialized)', schema: deviceSchema },
    404: { description: 'BRANCH_NOT_FOUND' },
    409: { description: 'Serial already used in this branch (DEVICE_SERIAL_TAKEN)' },
    422: { description: 'Branch is deactivated (BRANCH_INACTIVE)' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/devices/:id',
  tag,
  summary: 'Get a device and its initialization status',
  access: read,
  params: deviceParams,
  responses: { 200: { description: 'The device', schema: deviceSchema }, 404: { description: 'DEVICE_NOT_FOUND' } },
});

documentRoute({
  method: 'put',
  path: '/api/v1/devices/:id',
  tag,
  summary: 'Change the VSDC address (and, before initialization, the serial and environment)',
  access: manage,
  params: deviceParams,
  body: registry.register('UpdateDeviceRequest', updateDeviceSchema),
  responses: {
    200: { description: 'Device updated', schema: deviceSchema },
    404: { description: 'DEVICE_NOT_FOUND' },
    409: { description: 'DEVICE_ALREADY_INITIALIZED (serial or environment) or DEVICE_SERIAL_TAKEN' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/devices/:id/initialize',
  tag,
  summary: 'Initialize the device with the RRA VSDC',
  description: [
    "Calls the VSDC `POST /initializer/selectInitInfo` at the device's `vsdcBaseUrl` with `{ tin, bhfId, dvcSrlNo }` (no body needed here).",
    'On result `000` it stores dvcId, sdcId, mrcNo and the last invoice/receipt numbers, fills empty branch details from RRA, and audits UPDATE Device. Device keys are never stored.',
    'RRA errors carry `details.rraResultCd` and `details.rraResultMsg`.',
  ].join('\n\n'),
  access: manage,
  params: deviceParams,
  responses: {
    200: { description: 'Device initialized', schema: deviceSchema },
    404: { description: 'DEVICE_NOT_FOUND' },
    409: { description: 'Already initialized here (DEVICE_ALREADY_INITIALIZED) or at RRA, result 902 (DEVICE_ALREADY_INSTALLED)' },
    422: {
      description:
        'Serial not registered with RRA, result 901 (DEVICE_NOT_VALID); only a VSDC device, 903 (ONLY_VSDC_DEVICE); TIN mismatch (VSDC_TIN_MISMATCH); or device inactive (DEVICE_INACTIVE)',
    },
    502: { description: 'Other VSDC result code (VSDC_ERROR) or malformed VSDC response (VSDC_BAD_RESPONSE)' },
    503: { description: 'VSDC unreachable or timed out (VSDC_UNAVAILABLE)' },
  },
});
