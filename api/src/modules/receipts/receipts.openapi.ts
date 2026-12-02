import { RECEIPT_COUNTER_PERMISSIONS, receiptCountersQuerySchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

documentRoute({
  method: 'get',
  path: '/api/v1/receipts/counters',
  tag: 'Receipts',
  summary: 'Receipt counters of a device',
  description:
    'Last receipt number per label (NS, NR, CS, CR, TS, TR, PS) and the total counter, mirrored from the VSDC answers. The VSDC is the authority; the last mismatch (VSDC number ≠ last + 1) is reported.',
  access: RECEIPT_COUNTER_PERMISSIONS,
  query: receiptCountersQuerySchema,
  responses: {
    200: {
      description: 'Counters',
      schema: registry.register(
        'ReceiptCounters',
        z.object({
          deviceId: z.string().uuid(),
          deviceSerial: z.string(),
          total: z.number().int(),
          labels: z.array(z.object({ label: z.string(), lastNo: z.number().int(), mismatchAt: z.string().nullable(), mismatchNote: z.string().nullable() })),
          lastMismatch: z.object({ label: z.string(), at: z.string(), note: z.string() }).nullable(),
        }),
      ),
    },
    404: { description: 'DEVICE_NOT_FOUND' },
  },
});
