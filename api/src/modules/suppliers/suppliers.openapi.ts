import {
  SUPPLIER_STATEMENT_PERMISSIONS,
  statementQuerySchema,
  SUPPLIER_READ_PERMISSIONS,
  SUPPLIER_WRITE_PERMISSIONS,
  createSupplierSchema,
  listSuppliersQuerySchema,
  setSupplierActiveSchema,
  supplierItemCdSchema,
  updateSupplierSchema,
  upsertSupplierItemMapSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Suppliers';
const supplierSchema = registry.register(
  'Supplier',
  z.object({
    id: z.string().uuid(),
    tin: z.string().nullable().openapi({ example: '100600570' }),
    name: z.string().openapi({ example: 'SAMPLE TAXPAYER LTD' }),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    address: z.string().nullable(),
    paymentTermDays: z.number().int(),
    active: z.boolean(),
    itemMapCount: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  }),
);
const itemMapSchema = registry.register(
  'SupplierItemMap',
  z.object({
    supplierItemCd: z.string().openapi({ example: 'RW1NTXU0000006', description: 'spplrItemCd / bcncItemCd on RRA purchase lines' }),
    itemId: z.string().uuid(),
    itemCd: z.string(),
    itemName: z.string(),
    itemActive: z.boolean(),
    updatedAt: z.string().datetime(),
  }),
);
const params = z.object({ id: z.string().uuid().openapi({ description: 'Supplier id' }) });
const notFound = { description: 'SUPPLIER_NOT_FOUND' };

documentRoute({
  method: 'get',
  path: '/api/v1/suppliers',
  tag,
  summary: 'List suppliers',
  description: '`q` matches the name (contains) or the start of the TIN or phone. Active suppliers first.',
  access: SUPPLIER_READ_PERMISSIONS,
  query: listSuppliersQuerySchema,
  responses: {
    200: { description: 'One page of suppliers', schema: z.object({ data: z.array(supplierSchema), page: z.number(), pageSize: z.number(), total: z.number() }) },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/suppliers/:id',
  tag,
  summary: 'Get a supplier',
  access: SUPPLIER_READ_PERMISSIONS,
  params,
  responses: { 200: { description: 'The supplier', schema: supplierSchema }, 404: notFound },
});

documentRoute({
  method: 'post',
  path: '/api/v1/suppliers',
  tag,
  summary: 'Create a supplier',
  description: 'One supplier per TIN and company. The form checks the TIN with GET /rra/taxpayers/:tin. Audited.',
  access: SUPPLIER_WRITE_PERMISSIONS,
  body: registry.register('CreateSupplierRequest', createSupplierSchema),
  responses: { 201: { description: 'Supplier created', schema: supplierSchema }, 409: { description: 'SUPPLIER_TIN_TAKEN' } },
});

documentRoute({
  method: 'put',
  path: '/api/v1/suppliers/:id',
  tag,
  summary: 'Update a supplier',
  description: 'Full update. Audited.',
  access: SUPPLIER_WRITE_PERMISSIONS,
  params,
  body: registry.register('UpdateSupplierRequest', updateSupplierSchema),
  responses: { 200: { description: 'Supplier updated', schema: supplierSchema }, 404: notFound, 409: { description: 'SUPPLIER_TIN_TAKEN' } },
});

documentRoute({
  method: 'patch',
  path: '/api/v1/suppliers/:id/active',
  tag,
  summary: 'Deactivate or reactivate a supplier',
  description: 'Suppliers are never deleted. Audited.',
  access: SUPPLIER_WRITE_PERMISSIONS,
  params,
  body: registry.register('SetSupplierActiveRequest', setSupplierActiveSchema),
  responses: { 200: { description: 'Supplier updated', schema: supplierSchema }, 404: notFound },
});

documentRoute({
  method: 'get',
  path: '/api/v1/suppliers/:id/item-maps',
  tag,
  summary: 'Item mappings of a supplier',
  description: 'Supplier item codes mapped to our items; RRA purchases from this supplier use them automatically.',
  access: SUPPLIER_READ_PERMISSIONS,
  params,
  responses: { 200: { description: 'Mappings by supplier item code', schema: z.object({ data: z.array(itemMapSchema) }) }, 404: notFound },
});

documentRoute({
  method: 'post',
  path: '/api/v1/suppliers/:id/item-maps',
  tag,
  summary: 'Map a supplier item code to one of our items',
  description: 'Creates or replaces the mapping for this supplier item code. Audited.',
  access: SUPPLIER_WRITE_PERMISSIONS,
  params,
  body: registry.register('UpsertSupplierItemMapRequest', upsertSupplierItemMapSchema),
  responses: { 200: { description: 'The mapping', schema: itemMapSchema }, 404: notFound, 422: { description: 'ITEM_INVALID (not one of your items)' } },
});

documentRoute({
  method: 'delete',
  path: '/api/v1/suppliers/:id/item-maps/:supplierItemCd',
  tag,
  summary: 'Remove an item mapping',
  description: 'The next purchase line with this supplier item code must be mapped by hand again. Audited.',
  access: SUPPLIER_WRITE_PERMISSIONS,
  params: params.extend({ supplierItemCd: supplierItemCdSchema }),
  responses: { 204: { description: 'Removed' }, 404: { description: 'SUPPLIER_NOT_FOUND or SUPPLIER_ITEM_MAP_NOT_FOUND' } },
});

const supplierParams = z.object({ id: z.string().uuid().openapi({ description: 'Supplier id' }) });

documentRoute({
  method: 'get',
  path: '/api/v1/suppliers/:id/balance',
  tag: 'Suppliers',
  summary: 'What we owe the supplier',
  description:
    'owed = Σ open balances of approved credit purchases; advance = money paid and not allocated; balance = owed − advance. Only the caller\'s branches. The AP ageing report reads the same figure.',
  access: SUPPLIER_STATEMENT_PERMISSIONS,
  params: supplierParams,
  responses: {
    200: {
      description: 'Balance',
      schema: registry.register('SupplierBalance', z.object({ supplierId: z.string().uuid(), owed: z.string(), advance: z.string(), balance: z.string() })),
    },
    404: { description: 'SUPPLIER_NOT_FOUND' },
  },
});

const supplierStatement = registry.register(
  'SupplierStatement',
  z.object({
    supplier: z.object({ id: z.string().uuid(), name: z.string(), tin: z.string().nullable(), paymentTermDays: z.number().int() }),
    company: z.object({ tradeName: z.string(), tin: z.string(), address: z.string() }),
    from: z.string(),
    to: z.string(),
    openingBalance: z.string(),
    lines: z.array(
      z.object({
        date: z.string(),
        kind: z.enum(['PURCHASE', 'RETURN', 'PAYMENT']),
        reference: z.string().openapi({ example: 'PO 12' }),
        documentId: z.string().uuid().nullable(),
        description: z.string(),
        purchased: z.string(),
        reduced: z.string(),
        balance: z.string(),
      }),
    ),
    totalPurchased: z.string(),
    totalReduced: z.string(),
    closingBalance: z.string(),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/suppliers/:id/statement',
  tag: 'Suppliers',
  summary: 'Supplier statement with a running balance',
  description:
    'Approved credit purchases (increase what we owe), their returns and payments made (reduce it). Documents of the caller\'s branches only. Defaults to the last 90 days.',
  access: SUPPLIER_STATEMENT_PERMISSIONS,
  params: supplierParams,
  query: statementQuerySchema,
  responses: {
    200: { description: 'Statement', schema: supplierStatement },
    400: { description: 'STATEMENT_RANGE_INVALID' },
    404: { description: 'SUPPLIER_NOT_FOUND' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/suppliers/:id/statement.pdf',
  tag: 'Suppliers',
  summary: 'Supplier statement as an A4 PDF',
  description: 'The same data as the JSON statement. Audited as EXPORT Supplier.',
  access: SUPPLIER_STATEMENT_PERMISSIONS,
  params: supplierParams,
  query: statementQuerySchema,
  responses: { 200: { description: 'PDF file' }, 400: { description: 'STATEMENT_RANGE_INVALID' }, 404: { description: 'SUPPLIER_NOT_FOUND' } },
});
