import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const healthSchema = registry.register(
  'Health',
  z.object({
    status: z.literal('ok'),
    name: z.string().openapi({ example: 'ERP-CMSR' }),
    version: z.string().openapi({ example: '1.0.0', description: 'CIS version; must match the About dialog.' }),
    db: z.enum(['ok', 'down']),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/health',
  tag: 'System',
  summary: 'Service health',
  description: 'Liveness plus a database check. Always 200; `db` reports "down" when PostgreSQL is unreachable.',
  access: 'public',
  responses: { 200: { description: 'Service is up', schema: healthSchema } },
});
