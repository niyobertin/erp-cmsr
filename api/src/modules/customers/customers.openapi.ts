import {
  CUSTOMER_ACTIVE_PERMISSIONS,
  CUSTOMER_READ_PERMISSIONS,
  CUSTOMER_WRITE_PERMISSIONS,
  TAXPAYER_LOOKUP_PERMISSIONS,
  createCustomerSchema,
  listCustomersQuerySchema,
  setCustomerActiveSchema,
  taxpayerParamsSchema,
  updateCustomerSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Customers';
const customerSchema = registry.register(
  'Customer',
  z.object({
    id: z.string().uuid(),
    custNo: z.string().openapi({ example: '000000001', description: '9-digit per-company number, never edited' }),
    tin: z.string().nullable().openapi({ example: '100600570' }),
    name: z.string().openapi({ example: 'SAMPLE TAXPAYER LTD' }),
    mobile: z.string().nullable().openapi({ example: '0788123456' }),
    email: z.string().nullable(),
    address: z.string().nullable(),
    isBusiness: z.boolean().openapi({ description: 'Business customers need a TIN (purchase code at sale)' }),
    priceGroup: z.number().int().nullable().openapi({ description: '1–5, used by GET /items/lookup?customerId=' }),
    creditLimit: z.string().openapi({ example: '500000.00' }),
    paymentTermDays: z.number().int(),
    active: z.boolean(),
    syncStatus: z.enum(['PENDING', 'SENT', 'FAILED']).nullable().openapi({ description: 'RRA backup; null without TIN' }),
    syncError: z.string().nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
);
const params = z.object({ id: z.string().uuid().openapi({ description: 'Customer id' }) });
const notFound = { description: 'CUSTOMER_NOT_FOUND' };
const tinErrors = {
  404: { description: 'CUSTOMER_NOT_FOUND or TAXPAYER_NOT_FOUND (RRA answered 001)' },
  409: { description: 'CUSTOMER_TIN_TAKEN' },
  422: { description: 'TAXPAYER_DISCARDED (RRA status D) or another VSDC result code' },
  423: { description: 'DEVICE_NOT_INITIALIZED (a TIN cannot be checked)' },
  503: { description: 'VSDC_UNAVAILABLE' },
};

documentRoute({
  method: 'get',
  path: '/api/v1/customers',
  tag,
  summary: 'List customers',
  description: '`q` matches the name (contains), or the start of the TIN, mobile or custNo. Active customers first.',
  access: CUSTOMER_READ_PERMISSIONS,
  query: listCustomersQuerySchema,
  responses: {
    200: {
      description: 'One page of customers',
      schema: z.object({ data: z.array(customerSchema), page: z.number(), pageSize: z.number(), total: z.number() }),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/customers/:id',
  tag,
  summary: 'Get a customer',
  access: CUSTOMER_READ_PERMISSIONS,
  params,
  responses: { 200: { description: 'The customer', schema: customerSchema }, 404: notFound },
});

documentRoute({
  method: 'post',
  path: '/api/v1/customers',
  tag,
  summary: 'Create a customer',
  description:
    'A TIN is checked with RRA (/customers/selectCustomer) first. The custNo is generated. A customer with a TIN is queued for /branches/saveBrancheCustomers (RRA #62). Audited.',
  access: CUSTOMER_WRITE_PERMISSIONS,
  body: registry.register('CreateCustomerRequest', createCustomerSchema),
  responses: { 201: { description: 'Customer created', schema: customerSchema }, ...tinErrors },
});

documentRoute({
  method: 'put',
  path: '/api/v1/customers/:id',
  tag,
  summary: 'Update a customer',
  description: 'Full update. A new or changed TIN is checked with RRA. custNo is read-only (409 CUSTOMER_NO_READ_ONLY). Queued for RRA. Audited.',
  access: CUSTOMER_WRITE_PERMISSIONS,
  params,
  body: registry.register('UpdateCustomerRequest', updateCustomerSchema),
  responses: { 200: { description: 'Customer updated', schema: customerSchema }, ...tinErrors },
});

documentRoute({
  method: 'patch',
  path: '/api/v1/customers/:id/active',
  tag,
  summary: 'Deactivate or reactivate a customer',
  description: 'Customers are never deleted. RRA receives useYn N / Y. Audited.',
  access: CUSTOMER_ACTIVE_PERMISSIONS,
  params,
  body: registry.register('SetCustomerActiveRequest', setCustomerActiveSchema),
  responses: { 200: { description: 'Customer updated', schema: customerSchema }, 404: notFound },
});

documentRoute({
  method: 'get',
  path: '/api/v1/rra/taxpayers/:tin',
  tag,
  summary: 'Look up a taxpayer at RRA',
  description: 'Calls /customers/selectCustomer through the company\'s initialized device. Fills the customer form.',
  access: TAXPAYER_LOOKUP_PERMISSIONS,
  params: taxpayerParamsSchema,
  responses: {
    200: {
      description: 'Active taxpayer',
      schema: registry.register(
        'Taxpayer',
        z.object({
          tin: z.string(),
          name: z.string(),
          status: z.string().openapi({ example: 'A' }),
          province: z.string().nullable(),
          district: z.string().nullable(),
          sector: z.string().nullable(),
          location: z.string().nullable(),
        }),
      ),
    },
    404: { description: 'TAXPAYER_NOT_FOUND (RRA answered 001)' },
    422: { description: 'TAXPAYER_DISCARDED (status D; details.taxpayer) or another VSDC result code' },
    423: { description: 'DEVICE_NOT_INITIALIZED' },
    503: { description: 'VSDC_UNAVAILABLE' },
  },
});
