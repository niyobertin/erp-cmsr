import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';
import { saleLineSchema, salePaymentSchema, type SalesInvoiceDetailDto } from './sales.js';

/** Sales orders (CMSR-55). Writes need sales.create; reads also open to reports and the Auditor. */
export const SALES_ORDER_WRITE_PERMISSIONS = [PERMISSIONS.SALES_CREATE] as const;
export const SALES_ORDER_READ_PERMISSIONS = [
  PERMISSIONS.SALES_CREATE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

export const SALES_ORDER_STATUSES = ['DRAFT', 'CONFIRMED', 'INVOICED', 'CANCELLED'] as const;
export type SalesOrderStatus = (typeof SALES_ORDER_STATUSES)[number];

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** POST /sales-orders and PUT /sales-orders/:id (a DRAFT is replaced as a whole). */
export const salesOrderSchema = z
  .object({
    customerId: z.string({ required_error: 'Choose a customer' }).uuid('Choose a customer'),
    lines: z.array(saleLineSchema).min(1, 'Add at least one item').max(500, 'At most 500 lines'),
    notes: z.preprocess(blank, z.string().trim().max(400).optional()),
  })
  .strict();
export type SalesOrderInput = z.input<typeof salesOrderSchema>;
export type SalesOrder = z.output<typeof salesOrderSchema>;

export const listSalesOrdersQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(SALES_ORDER_STATUSES).optional()),
  customerId: z.preprocess(blank, z.string().uuid().optional()),
  q: z.preprocess(blank, z.string().trim().max(60).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListSalesOrdersQuery = z.output<typeof listSalesOrdersQuerySchema>;

/**
 * POST /sales-orders/:id/invoice (header Idempotency-Key): turns a CONFIRMED order into a normal sale.
 * Payments follow the sale rules; the unpaid part is a credit line (methodCd 02).
 */
export const invoiceSalesOrderSchema = z
  .object({
    payments: z.array(salePaymentSchema).min(1, 'Add a payment (use credit for the unpaid part)').max(10),
    warehouseId: z.preprocess(blank, z.string().uuid().optional()),
    remark: z.preprocess(blank, z.string().trim().max(400).optional()),
    /** The buyer's mobile (else the customer's) and, for a business, the purchase code RRA sent them. */
    custMobile: z.preprocess(blank, z.string().trim().max(20).optional()),
    purchaseCode: z.preprocess(blank, z.string().trim().max(6).optional()),
    /** CMSR-40: single-use manager override token for a credit part above the customer's limit. */
    overrideToken: z.preprocess(blank, z.string().trim().min(20).max(200).optional()),
  })
  .strict();
export type InvoiceSalesOrderInput = z.output<typeof invoiceSalesOrderSchema>;

export type SalesOrderLineDto = {
  lineNo: number;
  itemId: string;
  itemCd: string;
  itemName: string;
  qty: string;
  /** VAT-inclusive unit price stored on the order. */
  unitPrice: string;
  discountRate: string;
};

export type SalesOrderDto = {
  id: string;
  soNo: number;
  branchId: string;
  customerId: string;
  customerName: string;
  customerTin: string | null;
  status: SalesOrderStatus;
  notes: string | null;
  invoiceId: string | null;
  /** Number of the invoice it became, when INVOICED. */
  invoiceNo: number | null;
  lineCount: number;
  /** Σ qty × unit price after line discounts (VAT-inclusive, informational: the invoice is the tax document). */
  estimatedTotal: string;
  confirmedAt: string | null;
  createdAt: string;
  createdBy: string;
};

export type SalesOrderDetailDto = SalesOrderDto & { lines: SalesOrderLineDto[] };
export type SalesOrderListDto = { data: SalesOrderDto[]; page: number; pageSize: number; total: number };
export type InvoicedSalesOrderDto = { order: SalesOrderDetailDto; invoice: SalesInvoiceDetailDto };

/** One open receivable (CMSR-55 AR helper, used by the credit limit CMSR-43 and customer receipts CMSR-70). */
export type OpenReceivableDto = {
  invoiceId: string;
  invcNo: number;
  salesDate: string;
  dueDate: string | null;
  totAmt: string;
  openBalance: string;
  overdue: boolean;
};
