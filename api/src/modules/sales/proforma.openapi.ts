import {
  INVOICE_READ_PERMISSIONS,
  PERMISSIONS,
  convertProformaQuerySchema,
  convertProformaSchema,
  createProformaSchema,
  emailProformaSchema,
  listProformasQuerySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Proformas';
const proformaSummary = registry.register(
  'ProformaSummary',
  z.object({
    id: z.string().uuid(),
    invcNo: z.number().int(),
    label: z.literal('PS'),
    status: z.string(),
    custName: z.string().nullable(),
    totals: z.object({ totAmt: z.string() }),
    validUntil: z.string(),
    proformaStatus: z.enum(['OPEN', 'CONVERTED', 'EXPIRED']),
    convertedInvoiceId: z.string().uuid().nullable(),
  }),
);
const proformaDetail = registry.register(
  'ProformaDetail',
  proformaSummary.extend({
    lines: z.array(z.object({ itemId: z.string().uuid(), itemName: z.string(), qty: z.string() })),
    payments: z.array(z.object({ methodCd: z.string(), amount: z.string() })),
    receiptText: z.string().nullable(),
  }),
);

documentRoute({
  method: 'post',
  path: '/api/v1/proformas',
  tag,
  summary: 'Create a signed proforma (PS)',
  description:
    'Creates and signs a PS document with salesTyCd P. It does not collect payment or post stock, receivables, or accounting.',
  access: [PERMISSIONS.SALES_CREATE],
  branchScoped: true,
  body: registry.register('CreateProformaRequest', createProformaSchema),
  responses: {
    201: {
      description: 'Signed proforma with A4-ready receipt content',
      schema: z.object({
        invoice: proformaDetail,
        receiptText: z.string(),
        receiptHtml: z.string(),
        change: z.string(),
      }),
    },
    422: { description: 'Invalid cart or buyer information' },
    503: { description: 'VSDC unavailable; no official receipt is printed' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/proformas',
  tag,
  summary: 'List proformas',
  access: INVOICE_READ_PERMISSIONS,
  branchScoped: true,
  query: listProformasQuerySchema,
  responses: {
    200: {
      description: 'Paginated proformas',
      schema: z.object({
        data: z.array(proformaSummary),
        page: z.number(),
        pageSize: z.number(),
        total: z.number(),
      }),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/proformas/:id',
  tag,
  summary: 'Get a proforma',
  access: INVOICE_READ_PERMISSIONS,
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  responses: {
    200: { description: 'Proforma detail', schema: proformaDetail },
    404: { description: 'PROFORMA_NOT_FOUND' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/proformas/:id/pdf',
  tag,
  summary: 'Download a proforma as A4 PDF',
  access: INVOICE_READ_PERMISSIONS,
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  responses: {
    200: {
      description: 'A4 PDF (PROFORMA, no signature lines, not an official receipt)',
      schema: z.string().openapi({ format: 'binary' }),
    },
    404: { description: 'PROFORMA_NOT_FOUND' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/proformas/:id/email',
  tag,
  summary: 'Email a proforma PDF',
  access: [PERMISSIONS.SALES_CREATE],
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  body: emailProformaSchema,
  responses: {
    200: { description: 'Email accepted', schema: z.object({ sent: z.literal(true) }) },
    404: { description: 'PROFORMA_NOT_FOUND' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/proformas/:id/convert',
  tag,
  summary: 'Convert a proforma into a fresh normal sale (NS)',
  description:
    'Reprices at current prices and returns 409 PROFORMA_PRICE_CHANGES until the caller confirms with ?confirmPriceChanges=true. Conversion creates a new NS counter and invoice number.',
  access: [PERMISSIONS.SALES_CREATE],
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  query: convertProformaQuerySchema,
  body: convertProformaSchema,
  responses: {
    201: {
      description: 'Signed normal sale',
      schema: z.object({
        invoice: z.object({ id: z.string().uuid(), invcNo: z.number(), label: z.literal('NS') }),
        receiptText: z.string(),
        receiptHtml: z.string(),
        change: z.string(),
      }),
    },
    409: { description: 'Price changes require confirmation or the proforma is not open' },
    422: { description: 'The proforma is expired or sale validation failed' },
  },
});
