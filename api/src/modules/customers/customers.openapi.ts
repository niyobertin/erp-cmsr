import {
  CUSTOMER_ACTIVE_PERMISSIONS,
  CUSTOMER_READ_PERMISSIONS,
  CUSTOMER_WRITE_PERMISSIONS,
  STATEMENT_READ_PERMISSIONS,
  TAXPAYER_LOOKUP_PERMISSIONS,
  statementQuerySchema,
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

const customerParams = z.object({ id: z.string().uuid().openapi({ description: 'Customer id' }) });

documentRoute({
  method: 'get',
  path: '/api/v1/customers/:id/credit',
  tag,
  summary: 'Credit limit, outstanding balance and available credit',
  description:
    'limit 0 means the customer may not buy on credit. outstanding is the sum of the open balances of the customer\'s credit invoices, including ones still waiting for the VSDC signature.',
  access: STATEMENT_READ_PERMISSIONS,
  params: customerParams,
  responses: {
    200: {
      description: 'Credit summary',
      schema: registry.register(
        'CustomerCredit',
        z.object({
          customerId: z.string().uuid(),
          limit: z.string().openapi({ example: '500000.00' }),
          outstanding: z.string().openapi({ example: '120000.00' }),
          available: z.string().openapi({ example: '380000.00' }),
          paymentTermDays: z.number().int(),
        }),
      ),
    },
    404: { description: 'CUSTOMER_NOT_FOUND' },
  },
});

const statementSchema = registry.register(
  'CustomerStatement',
  z.object({
    customer: z.object({ id: z.string().uuid(), custNo: z.string(), name: z.string(), tin: z.string().nullable(), paymentTermDays: z.number().int(), creditLimit: z.string() }),
    company: z.object({ tradeName: z.string(), tin: z.string(), address: z.string() }),
    from: z.string(),
    to: z.string(),
    openingBalance: z.string(),
    lines: z.array(
      z.object({
        date: z.string(),
        kind: z.enum(['INVOICE', 'REFUND', 'PAYMENT']),
        reference: z.string().openapi({ example: 'NS 12' }),
        invoiceId: z.string().uuid().nullable(),
        description: z.string(),
        debit: z.string(),
        credit: z.string(),
        balance: z.string(),
      }),
    ),
    totalDebit: z.string(),
    totalCredit: z.string(),
    closingBalance: z.string(),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/customers/:id/statement',
  tag,
  summary: 'Customer statement with a running balance',
  description:
    'Approved credit sales (debit), refunds of credit sales and payments received (credit), with the balance after each line. Training, proforma and copy documents never appear. Defaults to the last 90 days.',
  access: STATEMENT_READ_PERMISSIONS,
  params: customerParams,
  query: statementQuerySchema,
  responses: {
    200: { description: 'Statement', schema: statementSchema },
    400: { description: 'STATEMENT_RANGE_INVALID' },
    404: { description: 'CUSTOMER_NOT_FOUND' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/customers/:id/statement.pdf',
  tag,
  summary: 'Customer statement as an A4 PDF',
  description: 'The same data as the JSON statement. Audited as EXPORT Customer.',
  access: STATEMENT_READ_PERMISSIONS,
  params: customerParams,
  query: statementQuerySchema,
  responses: {
    200: { description: 'PDF file' },
    400: { description: 'STATEMENT_RANGE_INVALID' },
    404: { description: 'CUSTOMER_NOT_FOUND' },
  },
});
