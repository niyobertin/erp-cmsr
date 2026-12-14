import {
  SALES_ORDER_READ_PERMISSIONS,
  SALES_ORDER_STATUSES,
  SALES_ORDER_WRITE_PERMISSIONS,
  invoiceSalesOrderSchema,
  listSalesOrdersQuerySchema,
  salesOrderSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Sales orders';
const write = SALES_ORDER_WRITE_PERMISSIONS;
const read = SALES_ORDER_READ_PERMISSIONS;
const params = z.object({ id: z.string().uuid().openapi({ description: 'Sales order id' }) });

const orderSummary = registry.register(
  'SalesOrder',
  z.object({
    id: z.string().uuid(),
    soNo: z.number().int().openapi({ description: 'Per-branch number without gaps' }),
    customerId: z.string().uuid(),
    customerName: z.string(),
    customerTin: z.string().nullable(),
    status: z.enum(SALES_ORDER_STATUSES),
    notes: z.string().nullable(),
    invoiceId: z.string().uuid().nullable(),
    invoiceNo: z.number().int().nullable(),
    lineCount: z.number().int(),
    estimatedTotal: z.string().openapi({ example: '118000.00' }),
    confirmedAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
    createdBy: z.string(),
  }),
);
const orderDetail = registry.register(
  'SalesOrderDetail',
  orderSummary.extend({
    lines: z.array(
      z.object({
        lineNo: z.number().int(),
        itemId: z.string().uuid(),
        itemCd: z.string(),
        itemName: z.string(),
        qty: z.string(),
        unitPrice: z.string(),
        discountRate: z.string(),
      }),
    ),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/sales-orders',
  tag,
  summary: 'List sales orders of the active branch',
  access: read,
  query: listSalesOrdersQuerySchema,
  responses: {
    200: {
      description: 'Orders, newest first',
      schema: z.object({ data: z.array(orderSummary), page: z.number(), pageSize: z.number(), total: z.number() }),
    },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales-orders',
  tag,
  summary: 'Create a draft sales order',
  description:
    'A sales order is not a fiscal document and does not reserve stock. Prices follow the customer price group unless a manager overrides them. Audited as CREATE SalesOrder.',
  access: write,
  body: registry.register('SalesOrderRequest', salesOrderSchema),
  responses: {
    201: { description: 'Draft order', schema: orderDetail },
    403: { description: 'PRICE_OVERRIDE_FORBIDDEN or DISCOUNT_LIMIT_EXCEEDED' },
    404: { description: 'CUSTOMER_NOT_FOUND or ITEM_NOT_FOUND' },
    422: { description: 'Inactive customer or item' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/sales-orders/:id',
  tag,
  summary: 'Get a sales order with its lines',
  access: read,
  params,
  responses: { 200: { description: 'Order', schema: orderDetail }, 404: { description: 'SALES_ORDER_NOT_FOUND' } },
});

documentRoute({
  method: 'put',
  path: '/api/v1/sales-orders/:id',
  tag,
  summary: 'Replace a draft sales order',
  access: write,
  params,
  body: salesOrderSchema,
  responses: {
    200: { description: 'Updated order', schema: orderDetail },
    404: { description: 'SALES_ORDER_NOT_FOUND' },
    409: { description: 'SALES_ORDER_LOCKED: only a DRAFT can be edited' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales-orders/:id/confirm',
  tag,
  summary: 'Confirm a draft order',
  access: write,
  params,
  responses: {
    200: { description: 'Confirmed order', schema: orderDetail },
    404: { description: 'SALES_ORDER_NOT_FOUND' },
    409: { description: 'SALES_ORDER_NOT_DRAFT' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales-orders/:id/cancel',
  tag,
  summary: 'Cancel a draft or confirmed order',
  access: write,
  params,
  responses: {
    200: { description: 'Cancelled order', schema: orderDetail },
    404: { description: 'SALES_ORDER_NOT_FOUND' },
    409: { description: 'SALES_ORDER_NOT_CANCELLABLE' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales-orders/:id/invoice',
  tag,
  summary: 'Invoice a confirmed order (normal sale, NS)',
  description:
    'Header Idempotency-Key required. Creates an NS through the normal sale service: stock is checked and released now, the VSDC signs the invoice, and the order becomes INVOICED. Pay the unpaid part with method 02 (credit): the invoice then carries dueDate and openBalance. If the VSDC refuses, the order returns to CONFIRMED.',
  access: write,
  params,
  body: registry.register('InvoiceSalesOrderRequest', invoiceSalesOrderSchema),
  responses: {
    201: { description: 'The signed invoice and the INVOICED order' },
    404: { description: 'SALES_ORDER_NOT_FOUND' },
    409: { description: 'SALES_ORDER_NOT_CONFIRMED or an idempotency conflict' },
    422: { description: 'Sale validation failed, e.g. PAYMENT_TOO_LOW, INSUFFICIENT_STOCK or an RRA result code' },
  },
});
