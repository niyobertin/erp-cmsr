import { Router } from 'express';
import {
  INVOICE_READ_PERMISSIONS,
  COPY_READ_PERMISSIONS,
  PRINT_PERMISSIONS,
  PERMISSIONS,
  SALE_PERMISSIONS,
  createInvoiceCopySchema,
  createSaleSchema,
  invoicePdfQuerySchema,
  listInvoicesQuerySchema,
  printInvoiceSchema,
  stockCheckQuerySchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { audit } from '../../middleware/audit.js';
import { branchScope } from '../../middleware/branchScope.js';
import { idempotency } from '../../middleware/idempotency.js';
import { requireInitializedDevice } from '../../middleware/requireInitializedDevice.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { requireVsdcAvailable } from '../../middleware/requireVsdcAvailable.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './sales.controller.js';

const sell = () => requirePermission(...SALE_PERMISSIONS);

/**
 * /api/v1/sales — normal sale flow (CMSR-50) and its checks (CMSR-45 stock, CMSR-39 client rules).
 * Invoices are never edited or deleted (no PUT / PATCH / DELETE): corrections are refunds (step 36).
 */
export const salesRouter: Router = Router();
salesRouter.get(
  '/stock-check',
  sell(),
  branchScope,
  validate({ query: stockCheckQuerySchema }),
  controller.stockCheck,
);
salesRouter.post(
  '/quote',
  sell(),
  branchScope,
  validate({ body: createSaleSchema }),
  controller.quote,
);
salesRouter.post(
  '/invoices',
  sell(),
  branchScope,
  requireInitializedDevice,
  requireVsdcAvailable,
  validate({ body: createSaleSchema }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.create,
);
salesRouter.get(
  '/invoices',
  requirePermission(...INVOICE_READ_PERMISSIONS),
  branchScope,
  validate({ query: listInvoicesQuerySchema }),
  controller.list,
);
salesRouter.get(
  '/invoices/:id',
  requirePermission(...INVOICE_READ_PERMISSIONS),
  branchScope,
  validate({ params: z.object({ id: z.string().uuid() }) }),
  controller.get,
);
salesRouter.post(
  '/invoices/:id/copy',
  requirePermission(PERMISSIONS.SALES_COPY),
  branchScope,
  requireInitializedDevice,
  requireVsdcAvailable,
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: createInvoiceCopySchema,
  }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.createCopy,
);
salesRouter.get(
  '/invoices/:id/copies',
  requirePermission(...COPY_READ_PERMISSIONS),
  branchScope,
  validate({ params: z.object({ id: z.string().uuid() }) }),
  controller.listCopies,
);
salesRouter.get(
  '/invoices/:id/receipt.pdf',
  requirePermission(...INVOICE_READ_PERMISSIONS),
  validate({ params: z.object({ id: z.string().uuid() }), query: invoicePdfQuerySchema }),
  controller.pdf,
);
salesRouter.post(
  '/invoices/:id/print',
  requirePermission(...PRINT_PERMISSIONS),
  branchScope,
  validate({ params: z.object({ id: z.string().uuid() }), body: printInvoiceSchema }),
  audit('EXPORT', 'SalesInvoice'),
  controller.printReceipt,
);
salesRouter.post(
  '/invoices/:id/refund',
  sell(),
  branchScope,
  requirePermission('sales.refund'),
  requireInitializedDevice,
  requireVsdcAvailable,
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({
      lines: z.array(z.object({ lineId: z.string(), qty: z.number() })),
      refundReasonCd: z.string(),
      justification: z.string(),
      recipientName: z.string(),
      payments: z.array(z.object({ methodCd: z.string(), amount: z.number() })),
    }),
  }),
  idempotency(),
  audit('CREATE', 'SalesInvoice'),
  controller.refund,
);
