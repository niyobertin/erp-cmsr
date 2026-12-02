import {
  PRINTER_MANAGE_PERMISSIONS,
  PRINTER_READ_PERMISSIONS,
  createPrinterSchema,
  listPrintersQuerySchema,
  setPrinterActiveSchema,
  updatePrinterSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Printers';
const params = z.object({ id: z.string().uuid().openapi({ description: 'Printer id' }) });
const printerSchema = registry.register(
  'Printer',
  z.object({
    id: z.string().uuid(),
    branchId: z.string().uuid(),
    name: z.string().openapi({ example: 'Till 1 printer' }),
    host: z.string().openapi({ example: '192.168.1.50' }),
    port: z.number().int().openapi({ example: 9100 }),
    width: z.union([z.literal(58), z.literal(80)]).openapi({ description: 'Paper width in mm' }),
    isDefault: z.boolean(),
    active: z.boolean(),
    createdAt: z.string(),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/printers',
  tag,
  summary: 'Printers of the active branch',
  description: 'The default printer first. Inactive printers only with `includeInactive=true`. A printer belongs to one branch (x-branch-id).',
  access: PRINTER_READ_PERMISSIONS,
  branchScoped: true,
  query: listPrintersQuerySchema,
  responses: { 200: { description: 'The branch printers', schema: z.object({ data: z.array(printerSchema) }) } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/printers',
  tag,
  summary: 'Add a network printer',
  description:
    'Raw network printer (TCP, usually port 9100). Making it the default clears the previous default of the branch. Audited.',
  access: PRINTER_MANAGE_PERMISSIONS,
  branchScoped: true,
  body: registry.register('CreatePrinterRequest', createPrinterSchema),
  responses: {
    201: { description: 'Printer created', schema: printerSchema },
    409: { description: 'PRINTER_NAME_TAKEN' },
  },
});

documentRoute({
  method: 'put',
  path: '/api/v1/printers/:id',
  tag,
  summary: 'Change a printer',
  description: 'Audited with before/after. Deactivating the default printer clears its default flag.',
  access: PRINTER_MANAGE_PERMISSIONS,
  branchScoped: true,
  params,
  body: registry.register('UpdatePrinterRequest', updatePrinterSchema),
  responses: {
    200: { description: 'Printer updated', schema: printerSchema },
    404: { description: 'PRINTER_NOT_FOUND' },
    409: { description: 'PRINTER_NAME_TAKEN' },
  },
});

documentRoute({
  method: 'patch',
  path: '/api/v1/printers/:id/active',
  tag,
  summary: 'Activate or deactivate a printer',
  description: 'Printers are deactivated, never deleted; a deactivated printer disappears from the POS but stays on past invoices. Audited.',
  access: PRINTER_MANAGE_PERMISSIONS,
  branchScoped: true,
  params,
  body: setPrinterActiveSchema,
  responses: { 200: { description: 'Printer updated', schema: printerSchema }, 404: { description: 'PRINTER_NOT_FOUND' } },
});

documentRoute({
  method: 'post',
  path: '/api/v1/printers/:id/test',
  tag,
  summary: 'Print a test slip',
  description: 'Sends a short test slip (company name, printer name, date and time) and reports whether the printer accepted it. Audited.',
  access: PRINTER_MANAGE_PERMISSIONS,
  branchScoped: true,
  params,
  responses: {
    200: { description: 'The printer accepted the test slip', schema: z.object({ sent: z.literal(true), bytes: z.number().int() }) },
    404: { description: 'PRINTER_NOT_FOUND' },
    409: { description: 'PRINTER_INACTIVE' },
    502: { description: 'PRINTER_UNREACHABLE' },
  },
});
