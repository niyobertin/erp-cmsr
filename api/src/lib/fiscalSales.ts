import type { Prisma } from '@prisma/client';

/** Fiscal sales are original normal-sale receipts only; training, copies, refunds and proformas are excluded. */
export const fiscalSalesOnly: Prisma.SalesInvoiceWhereInput = {
  salesType: 'NORMAL',
  receiptType: 'SALE',
};
