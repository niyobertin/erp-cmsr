import {
  INVOICE_READ_PERMISSIONS,
  COPY_READ_PERMISSIONS,
  PERMISSIONS,
  PRINT_PERMISSIONS,
  SALE_PERMISSIONS,
  createSaleSchema,
  createInvoiceCopySchema,
  invoicePdfQuerySchema,
  listTrainingInvoicesQuerySchema,
  listInvoicesQuerySchema,
  printInvoiceSchema,
  refundSaleSchema,
  stockCheckQuerySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Sales';

documentRoute({
  method: 'get',
  path: '/api/v1/sales/stock-check',
  tag,
  summary: 'Check a cart against the branch stock',
  description:
    'POS pre-validation (nothing is locked): `lines=<itemId>:<qty>,…`. Goods must not exceed the warehouse balance (the same item on several lines counts together); services are always sufficient. The sale itself checks again with row locks.',
  access: SALE_PERMISSIONS,
  branchScoped: true,
  query: stockCheckQuerySchema,
  responses: {
    200: {
      description: 'Result per item',
      schema: registry.register(
        'StockCheck',
        z.object({
          ok: z.boolean(),
          warehouseId: z.string().uuid(),
          lines: z.array(
            z.object({
              itemId: z.string(),
              itemCd: z.string(),
              name: z.string(),
              requested: z.string(),
              available: z.string(),
              service: z.boolean(),
              sufficient: z.boolean(),
            }),
          ),
        }),
      ),
    },
    404: { description: 'ITEM_NOT_FOUND' },
    422: { description: 'WAREHOUSE_INVALID' },
  },
});

const totals = z.object({
  totItemCnt: z.number().int(),
  taxblAmtA: z.string(),
  taxblAmtB: z.string(),
  taxblAmtC: z.string(),
  taxblAmtD: z.string(),
  taxRtA: z.string(),
  taxRtB: z.string(),
  taxRtC: z.string(),
  taxRtD: z.string(),
  taxAmtA: z.string(),
  taxAmtB: z.string(),
  taxAmtC: z.string(),
  taxAmtD: z.string(),
  totTaxblAmt: z.string(),
  totTaxAmt: z.string(),
  totAmt: z.string(),
  totDiscount: z.string(),
});
const line = z.object({
  itemSeq: z.number(),
  itemId: z.string(),
  itemCd: z.string(),
  itemName: z.string(),
  qty: z.string(),
  unitPrice: z.string(),
  supplyAmt: z.string(),
  discountRate: z.string(),
  discountAmt: z.string(),
  taxTyCd: z.string(),
  taxableAmt: z.string(),
  taxAmt: z.string(),
  totalAmt: z.string(),
  refundedQty: z.string().optional().openapi({ description: "Quantity already returned by refunds" }),
});
const invoice = z.object({
  id: z.string().uuid(),
  invcNo: z.number().int(),
  label: z.string().openapi({ example: 'NS' }),
  originalInvoiceId: z.string().uuid().nullable().openapi({ description: 'Refunds and copies: the invoice they refer to' }),
  status: z.enum(['DRAFT', 'PENDING_SIGNATURE', 'APPROVED', 'FAILED', 'CANCELLED', 'REFUNDED']),
  custTin: z.string().nullable(),
  custName: z.string().nullable(),
  totals,
  rraResultCd: z.string().nullable(),
  rraResultMsg: z.string().nullable(),
  printedAt: z
    .string()
    .nullable()
    .openapi({ description: 'First print of the original receipt (CMSR-61); null = not printed' }),
  createdAt: z.string(),
});
const invoiceSchema = registry.register('SalesInvoice', invoice);
const detailSchema = registry.register(
  'SalesInvoiceDetail',
  invoice.extend({
    lines: z.array(line),
    payments: z.array(
      z.object({ methodCd: z.string(), amount: z.string(), reference: z.string().nullable() }),
    ),
    signature: z
      .object({
        rcptNo: z.number(),
        totRcptNo: z.number(),
        label: z.string(),
        sdcId: z.string(),
        mrcNo: z.string(),
        internalData: z.string().nullable(),
        receiptSign: z.string().nullable(),
        vsdcIssuedAt: z.string(),
        qrPayload: z.string().nullable(),
      })
      .nullable(),
    journalEntryId: z.string().nullable(),
    receiptText: z.string().nullable(),
  }),
);
const saleBody = registry.register('CreateSaleRequest', createSaleSchema);

documentRoute({
  method: 'post',
  path: '/api/v1/sales/quote',
  tag,
  summary: 'Price a cart (preview)',
  description:
    'Client rules, prices for the buyer price group, tax engine and payment check. Nothing is saved, signed or locked.',
  access: SALE_PERMISSIONS,
  branchScoped: true,
  body: saleBody,
  responses: {
    200: {
      description: 'The priced cart',
      schema: z.object({
        lines: z.array(line),
        totals,
        change: z.string(),
        paid: z.string(),
        due: z.string(),
      }),
    },
    400: { description: 'Client rule broken (PURCHASE_CODE_REQUIRED, MOBILE_REQUIRED, …)' },
    403: { description: 'PRICE_OVERRIDE_FORBIDDEN or DISCOUNT_LIMIT_EXCEEDED' },
    422: { description: 'ITEM_INACTIVE …' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales/invoices',
  tag,
  summary: 'Normal sale (NS): sign and print',
  description:
    'Header `Idempotency-Key` required (a new UUID per cart; the same key and body return the same invoice). Two-transaction pattern: the invoice is stored PENDING_SIGNATURE, `/trnsSales/saveSales` is called with no transaction open, and only on 000 is it APPROVED, journaled and posted to stock. Returns the receipt text and printable HTML. Audited.',
  access: SALE_PERMISSIONS,
  branchScoped: true,
  body: saleBody,
  responses: {
    201: {
      description: 'Signed invoice',
      schema: z.object({
        invoice: detailSchema,
        receiptText: z.string(),
        receiptHtml: z.string(),
        change: z.string(),
      }),
    },
    400: { description: 'Client rule broken, IDEMPOTENCY_KEY_REQUIRED' },
    403: { description: 'PRICE_OVERRIDE_FORBIDDEN or DISCOUNT_LIMIT_EXCEEDED' },
    409: { description: 'IDEMPOTENCY_KEY_REUSED, IDEMPOTENCY_IN_PROGRESS, or VSDC_UNCONFIRMED_RECEIPT (an earlier receipt of this device still waits for the VSDC answer)' },
    422: {
      description:
        'INSUFFICIENT_STOCK, PAYMENT_TOO_LOW, a VSDC refusal (881–884…): the invoice is FAILED, nothing printed',
    },
    423: { description: 'DEVICE_NOT_INITIALIZED or VSDC_BLOCKED' },
    503: { description: 'VSDC_NO_ANSWER: not known whether the VSDC signed it; nothing printed. The invoice keeps its number; send the same request again (or let the worker retry) to finish it' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/sales/invoices',
  tag,
  summary: 'List invoices',
  description:
    'Invoices of the caller’s branches, newest first. `q`: customer name, TIN or invoice number.',
  access: INVOICE_READ_PERMISSIONS,
  query: listInvoicesQuerySchema,
  responses: {
    200: {
      description: 'One page',
      schema: z.object({
        data: z.array(invoiceSchema),
        page: z.number(),
        pageSize: z.number(),
        total: z.number(),
      }),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/sales/invoices/:id',
  tag,
  summary: 'Invoice detail (read-only)',
  description: 'Lines, payments, the stored VSDC signature and the journaled receipt text.',
  access: INVOICE_READ_PERMISSIONS,
  params: z.object({ id: z.string().uuid() }),
  responses: {
    200: { description: 'The invoice', schema: detailSchema },
    404: { description: 'INVOICE_NOT_FOUND' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales/invoices/:id/refund',
  tag,
  summary: 'Issue a normal refund (NR)',
  description:
    'Creates and signs a Normal Refund against an approved invoice. The original invoice is never edited directly.',
  access: [PERMISSIONS.SALES_CREATE, PERMISSIONS.SALES_REFUND],
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    lines: z.array(z.object({ lineId: z.string().uuid(), qty: z.number().positive() })),
    refundReasonCd: z.string(),
    justification: z.string(),
    recipientName: z.string(),
    payments: z.array(z.object({ methodCd: z.string(), amount: z.number().nonnegative() })),
  }),
  responses: {
    201: { description: 'Refund invoice created', schema: z.unknown() },
    404: { description: 'INVOICE_NOT_FOUND' },
    422: { description: 'Refund validation or RRA result failure' },
  },
});

const createdSale = z.object({
  invoice: detailSchema,
  receiptText: z.string(),
  receiptHtml: z.string(),
  change: z.string(),
});

documentRoute({
  method: 'post',
  path: '/api/v1/training/sales/invoices',
  tag,
  summary: 'Training sale (TS): sign without fiscal side effects',
  description:
    'Creates a separately permissioned training sale, signed with salesTyCd T. Training receipts are not official and never post stock or accounting. Requires an Idempotency-Key.',
  access: [PERMISSIONS.SALES_TRAINING],
  branchScoped: true,
  body: saleBody,
  responses: {
    201: { description: 'Signed training invoice', schema: createdSale },
    400: { description: 'Invalid training sale or missing Idempotency-Key' },
    403: { description: 'sales.training permission required' },
    422: { description: 'Payment or RRA result failure' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/training/sales/invoices/:id/refund',
  tag,
  summary: 'Training refund (TR): sign without fiscal side effects',
  description:
    'Creates a training refund only for an approved TS invoice, signed with salesTyCd T and rcptTyCd R. Requires an Idempotency-Key.',
  access: [PERMISSIONS.SALES_TRAINING],
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  body: refundSaleSchema,
  responses: {
    201: { description: 'Signed training refund', schema: createdSale },
    403: { description: 'sales.training permission required' },
    404: { description: 'INVOICE_NOT_FOUND' },
    422: { description: 'Refund validation or RRA result failure' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/training/sales/invoices',
  tag,
  summary: 'List training documents',
  description: 'Lists TS/TR invoices for the selected branch, newest first.',
  access: [PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW],
  branchScoped: true,
  query: listTrainingInvoicesQuerySchema,
  responses: {
    200: {
      description: 'One page of training documents',
      schema: z.object({
        data: z.array(invoiceSchema),
        page: z.number(),
        pageSize: z.number(),
        total: z.number(),
      }),
    },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/sales/invoices/:id/receipt.pdf',
  tag,
  summary: 'Invoice PDF (A4 or 80 mm)',
  description: [
    'The signed invoice as a PDF download, laid out like the supplied invoice templates: A4 (`invoice-NS-<n>-A4.pdf`) or 80 mm (`invoice-NS-<n>-80mm.pdf`).',
    'Company name, TIN and address, phone and email, items, tax totals, payments, SDC data, internal data, signature, MRC and the QR code come from the invoice and its VSDC signature; nothing is hardcoded.',
    "The company logo is the company's own `logoUrl` when set, otherwise the bundled template logo. The RRA EBM badge is the bundled template logo. Only signed invoices have a PDF.",
    'The PDF of a normal receipt (NS, NR) is the original: downloading it needs a permission to sell or print copies, counts as handing it over and works **once** (409 ALREADY_PRINTED afterwards, or after a print). Copy, training and proforma documents are marked as such and can be downloaded again.',
  ].join('\n\n'),
  access: INVOICE_READ_PERMISSIONS,
  params: z.object({ id: z.string().uuid() }),
  query: invoicePdfQuerySchema,
  responses: {
    200: { description: 'application/pdf' },
    404: { description: 'INVOICE_NOT_FOUND' },
    409: { description: 'RECEIPT_NOT_AVAILABLE: the invoice is not signed' },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales/invoices/:id/print',
  tag,
  summary: 'Print the original receipt (first print only)',
  description: [
    'Writes the journaled receipt to a raw network printer as ESC/POS bytes (`transport: "NETWORK"`, always the 80 mm receipt text), or prints the invoice template in the browser (`transport: "BROWSER"`).',
    '`format` chooses the paper of a browser print: `A4` for the A4 sheet, `MM80` for the 80 mm invoice (default `MM80`). A4 is always printed through the browser.',
    'The original prints **once**: an invoice whose `printedAt` is set answers 409 ALREADY_PRINTED; reprints are CS/CR copies signed by the VSDC (step 37).',
    'A 60-second lease stops two tills printing the same original; a print whose bytes reached the printer counts as printed even when the printer did not confirm.',
    'Branch-scoped (`x-branch-id`). Audited as EXPORT.',
  ].join('\n\n'),
  access: PRINT_PERMISSIONS,
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  body: registry.register('PrintInvoiceRequest', printInvoiceSchema),
  responses: {
    200: {
      description: 'Printed (NETWORK) or ready to print in the browser (BROWSER)',
      schema: z.discriminatedUnion('transport', [
        z.object({
          transport: z.literal('NETWORK'),
          printedAt: z.string(),
          printer: z.object({ id: z.string(), name: z.string() }),
        }),
        z.object({
          transport: z.literal('BROWSER'),
          printedAt: z.string(),
          printer: z.null(),
          format: z.enum(['A4', 'MM80']),
          receiptHtml: z.string(),
        }),
      ]),
    },
    404: { description: 'INVOICE_NOT_FOUND or PRINTER_NOT_FOUND' },
    409: {
      description:
        'ALREADY_PRINTED, PRINT_IN_PROGRESS, RECEIPT_NOT_AVAILABLE, PRINTER_NOT_CONFIGURED or PRINTER_INACTIVE',
    },
    422: { description: 'PRINTER_WIDTH_MISMATCH: the receipt is wider than the printer paper' },
    502: {
      description:
        'PRINTER_UNREACHABLE (nothing printed) or PRINTER_UNCONFIRMED (may have printed; never reprinted)',
    },
  },
});

documentRoute({
  method: 'post',
  path: '/api/v1/sales/invoices/:id/copy',
  tag,
  summary: 'Create a signed copy receipt (CS/CR)',
  description:
    'Copies an approved NS or NR without repricing or posting stock/accounting changes. The copy is linked to the source invoice and signed through saveSales with salesTyCd C. Requires Idempotency-Key.',
  access: [PERMISSIONS.SALES_COPY],
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  body: registry.register('CreateInvoiceCopyRequest', createInvoiceCopySchema),
  responses: {
    201: {
      description: 'Signed, journaled and printable copy invoice',
      schema: z.object({
        invoice: detailSchema,
        receiptText: z.string(),
        receiptHtml: z.string(),
        change: z.string(),
      }),
    },
    400: { description: 'IDEMPOTENCY_KEY_REQUIRED' },
    404: { description: 'INVOICE_NOT_FOUND' },
    409: { description: 'COPY_SOURCE_INVALID' },
    503: { description: 'VSDC_UNAVAILABLE: no unsigned copy is printed' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/sales/invoices/:id/copies',
  tag,
  summary: 'List signed copies of an invoice',
  access: COPY_READ_PERMISSIONS,
  branchScoped: true,
  params: z.object({ id: z.string().uuid() }),
  responses: {
    200: {
      description: 'Copy history, newest first',
      schema: z.array(
        z.object({
          id: z.string().uuid(),
          invcNo: z.number().int(),
          label: z.enum(['CS', 'CR']),
          status: z.enum([
            'DRAFT',
            'PENDING_SIGNATURE',
            'APPROVED',
            'FAILED',
            'CANCELLED',
            'REFUNDED',
          ]),
          createdAt: z.string(),
          issuedBy: z.string(),
          signature: z
            .object({
              rcptNo: z.number(),
              totRcptNo: z.number(),
              label: z.string(),
              sdcId: z.string(),
            })
            .nullable(),
        }),
      ),
    },
    404: { description: 'INVOICE_NOT_FOUND' },
  },
});
