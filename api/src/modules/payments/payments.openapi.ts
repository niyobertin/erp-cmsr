import {
  BANK_ACCOUNT_READ_PERMISSIONS,
  BANK_ACCOUNT_WRITE_PERMISSIONS,
  PARTY_TYPES,
  PAYMENT_READ_PERMISSIONS,
  PAYMENT_WRITE_PERMISSIONS,
  bankAccountSchema,
  createPaymentSchema,
  listPaymentsQuerySchema,
  openDocumentsQuerySchema,
  setBankAccountActiveSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Payments';
const idParams = z.object({ id: z.string().uuid().openapi({ description: 'Payment or bank account id' }) });

const payment = registry.register(
  'PartyPayment',
  z.object({
    id: z.string().uuid(),
    paymentNo: z.number().int().openapi({ description: 'Per-branch receipt number without gaps' }),
    partyType: z.enum(PARTY_TYPES),
    partyId: z.string().uuid(),
    partyName: z.string(),
    methodCd: z.string().openapi({ example: '06' }),
    bankAccountId: z.string().uuid().nullable(),
    bankAccountName: z.string().nullable(),
    amount: z.string().openapi({ example: '50000.00' }),
    allocations: z.array(z.object({ documentId: z.string().uuid(), reference: z.string().openapi({ example: 'NS 12' }), amount: z.string() })),
    unallocated: z.string().openapi({ description: 'Kept as customer credit / supplier advance' }),
    paidAt: z.string().datetime(),
    reference: z.string().nullable(),
    createdBy: z.string(),
    createdAt: z.string().datetime(),
  }),
);

documentRoute({
  method: 'post',
  path: '/api/v1/payments',
  tag,
  summary: 'Record a customer receipt or a supplier payment',
  description:
    'Header Idempotency-Key required. Customers need sales.create, suppliers purchases.manage. In one transaction the documents are locked, each allocation must be within the document\'s open balance, the allocations within the payment, the open balances are reduced and the rest is kept as customer credit / supplier advance. Not a fiscal document: no VSDC call. Journal posting arrives with CMSR-71.',
  access: PAYMENT_WRITE_PERMISSIONS,
  body: registry.register('CreatePaymentRequest', createPaymentSchema),
  responses: {
    201: { description: 'Payment recorded', schema: payment },
    403: { description: 'PAYMENT_NOT_ALLOWED for this party type' },
    404: { description: 'CUSTOMER_NOT_FOUND, SUPPLIER_NOT_FOUND, DOCUMENT_NOT_FOUND or BANK_ACCOUNT_NOT_FOUND' },
    422: { description: 'ALLOCATION_EXCEEDS_BALANCE, ALLOCATIONS_EXCEED_PAYMENT, ALLOCATION_DUPLICATE or PAYMENT_METHOD_INVALID' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/payments',
  tag,
  summary: 'List payments',
  access: PAYMENT_READ_PERMISSIONS,
  query: listPaymentsQuerySchema,
  responses: { 200: { description: 'Payments, newest first', schema: z.object({ data: z.array(payment), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/payments/open-documents',
  tag,
  summary: 'Open documents a payment can be allocated to',
  description: 'Credit invoices (customer) or credit purchases (supplier) with an open balance, oldest due date first, plus the credit already held for the party.',
  access: PAYMENT_READ_PERMISSIONS,
  query: openDocumentsQuerySchema,
  responses: {
    200: {
      description: 'Open documents',
      schema: z.object({
        partyType: z.enum(PARTY_TYPES),
        partyId: z.string().uuid(),
        partyName: z.string(),
        documents: z.array(z.object({ documentId: z.string().uuid(), reference: z.string(), date: z.string(), dueDate: z.string().nullable(), total: z.string(), openBalance: z.string(), overdue: z.boolean() })),
        credit: z.string(),
      }),
    },
    404: { description: 'CUSTOMER_NOT_FOUND or SUPPLIER_NOT_FOUND' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/payments/:id',
  tag,
  summary: 'Get a payment',
  access: PAYMENT_READ_PERMISSIONS,
  params: idParams,
  responses: { 200: { description: 'Payment', schema: payment }, 404: { description: 'PAYMENT_NOT_FOUND' } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/payments/:id/receipt.pdf',
  tag,
  summary: 'Payment receipt of a customer payment (PDF)',
  description: 'A non-fiscal "PAYMENT RECEIPT" that says it is not a tax receipt. Only for money received from a customer. Audited as EXPORT PartyPayment.',
  access: PAYMENT_READ_PERMISSIONS,
  params: idParams,
  responses: { 200: { description: 'PDF file' }, 404: { description: 'PAYMENT_NOT_FOUND' }, 422: { description: 'RECEIPT_NOT_AVAILABLE for a supplier payment' } },
});

const bank = registry.register(
  'BankAccount',
  z.object({ id: z.string().uuid(), name: z.string(), bankName: z.string(), accountId: z.string().openapi({ description: 'Ledger account' }), active: z.boolean(), createdAt: z.string().datetime() }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/bank-accounts',
  tag,
  summary: 'List bank accounts',
  description: 'Active accounts by default; ?includeInactive=true lists all.',
  access: BANK_ACCOUNT_READ_PERMISSIONS,
  responses: { 200: { description: 'Bank accounts', schema: z.object({ data: z.array(bank) }) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/bank-accounts',
  tag,
  summary: 'Create a bank account',
  access: BANK_ACCOUNT_WRITE_PERMISSIONS,
  body: registry.register('BankAccountRequest', bankAccountSchema),
  responses: { 201: { description: 'Created', schema: bank }, 409: { description: 'BANK_ACCOUNT_NAME_TAKEN' } },
});
documentRoute({
  method: 'put',
  path: '/api/v1/bank-accounts/:id',
  tag,
  summary: 'Update a bank account',
  access: BANK_ACCOUNT_WRITE_PERMISSIONS,
  params: idParams,
  body: bankAccountSchema,
  responses: { 200: { description: 'Updated', schema: bank }, 404: { description: 'BANK_ACCOUNT_NOT_FOUND' }, 409: { description: 'BANK_ACCOUNT_NAME_TAKEN' } },
});
documentRoute({
  method: 'patch',
  path: '/api/v1/bank-accounts/:id/active',
  tag,
  summary: 'Deactivate or reactivate a bank account',
  description: 'Bank accounts are never deleted: past payments keep pointing at them.',
  access: BANK_ACCOUNT_WRITE_PERMISSIONS,
  params: idParams,
  body: setBankAccountActiveSchema,
  responses: { 200: { description: 'Updated', schema: bank }, 404: { description: 'BANK_ACCOUNT_NOT_FOUND' } },
});
