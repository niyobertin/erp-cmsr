import { PERMISSIONS, POS_PERMISSIONS } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute } from '../../lib/openapi/registry.js';

documentRoute({
  method: 'get',
  path: '/api/v1/pos/bootstrap',
  tag: 'POS',
  summary: 'Till start-up data',
  description:
    'Active catalogue (lite: id, itemCd, name, barcode, prices L1–L5, tax type, product type, category), categories, payment methods (code class 07), tax rates, branch receipt messages, settings and cashier rights including training mode. Strong ETag; send If-None-Match to get 304 when nothing changed.',
  access: [...POS_PERMISSIONS, PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW],
  branchScoped: true,
  responses: {
    200: { description: 'Start-up data', schema: z.object({ generatedAt: z.string(), items: z.array(z.object({}).passthrough()), categories: z.array(z.object({}).passthrough()) }).passthrough() },
    304: { description: 'Not modified (If-None-Match matched)' },
  },
});
