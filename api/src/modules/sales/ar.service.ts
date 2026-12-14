import type { Prisma } from '@prisma/client';
import { toKigaliIsoDate, type OpenReceivableDto } from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';

/**
 * Receivables of credit sales (CMSR-55, RRA #18). An approved credit invoice carries `openBalance`, the part
 * the customer has not paid yet. This helper is the single reader of that balance: the credit limit check
 * (CMSR-40), customer receipts (CMSR-70) and the AR ageing report (CMSR-72) build on it.
 */
export type ArContext = { companyId: string; branchId?: string };

const open = (ctx: ArContext, customerId: string): Prisma.SalesInvoiceWhereInput => ({
  companyId: ctx.companyId,
  ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
  customerId,
  salesType: 'NORMAL',
  receiptType: 'SALE',
  status: { in: ['APPROVED', 'REFUNDED'] },
  openBalance: { gt: 0 },
});

/** The customer's open credit invoices, oldest due date first (FIFO for receipts). */
export async function openInvoices(
  customerId: string,
  ctx: ArContext,
  asOf: Date = new Date(),
): Promise<OpenReceivableDto[]> {
  const rows = await prisma.salesInvoice.findMany({
    where: open(ctx, customerId),
    orderBy: [{ dueDate: 'asc' }, { invcNo: 'asc' }],
    select: { id: true, invcNo: true, salesDate: true, dueDate: true, totAmt: true, openBalance: true },
  });
  const today = toKigaliIsoDate(asOf);
  return rows.map((row) => {
    const dueDate = row.dueDate ? toKigaliIsoDate(row.dueDate) : null;
    return {
      invoiceId: row.id,
      invcNo: row.invcNo,
      salesDate: toKigaliIsoDate(row.salesDate),
      dueDate,
      totAmt: row.totAmt.toFixed(2),
      openBalance: row.openBalance.toFixed(2),
      overdue: dueDate !== null && dueDate < today,
    };
  });
}

/** What the customer owes in total on open credit invoices ("0.00" when nothing is open). */
export async function totalOpenBalance(customerId: string, ctx: ArContext): Promise<string> {
  const sum = await prisma.salesInvoice.aggregate({ where: open(ctx, customerId), _sum: { openBalance: true } });
  return (sum._sum.openBalance ?? 0).toString() === '0' ? '0.00' : sum._sum.openBalance!.toFixed(2);
}
