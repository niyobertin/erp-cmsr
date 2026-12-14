import { PERMISSIONS, POS_PERMISSIONS, fefoQuerySchema } from '@cmsr/shared';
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

documentRoute({
  method: 'get',
  path: '/api/v1/pos/fefo-suggestion',
  tag: 'POS',
  summary: 'Suggested batches for an expiry-tracked item',
  description: 'Batches of the branch\'s default warehouse, earliest expiry first, expired ones left out. The stock ledger takes sales from them in this order (FEFO). trackExpiry=false means the item has no batches.',
  access: [...POS_PERMISSIONS, PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW],
  branchScoped: true,
  query: fefoQuerySchema,
  responses: {
    200: {
      description: 'Suggestion',
      schema: z.object({
        itemId: z.string().uuid(),
        trackExpiry: z.boolean(),
        batches: z.array(z.object({ batchNo: z.string(), expiryDate: z.string().nullable(), qty: z.string(), daysLeft: z.number().int().nullable() })),
      }),
    },
    404: { description: 'ITEM_NOT_FOUND' },
  },
});
