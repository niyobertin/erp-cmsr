import { Decimal } from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';

/**
 * Accounts payable of credit purchases (CMSR-42): the SINGLE source of what we owe a supplier. The supplier
 * statement and the AP ageing report (CMSR-72) both read it, so they always agree.
 *
 *   balance due = Σ Purchase.openBalance of approved credit purchases − advances paid to the supplier
 *
 * `branchIds` limits it to the branches of the caller; without it the whole company is meant (reports, jobs).
 * Advances are the unallocated part of supplier payments (CMSR-70) in the same scope.
 */
export type ApContext = { companyId: string; branchIds?: string[] };

const scope = (ctx: ApContext) => ({ companyId: ctx.companyId, ...(ctx.branchIds ? { branchId: { in: ctx.branchIds } } : {}) });

export type OpenPurchase = { purchaseId: string; purchaseNo: string; purchasedAt: Date; totalAmount: string; openBalance: string };

/** Credit purchases the supplier has not been fully paid for, oldest first. */
export async function openPurchases(supplierId: string, ctx: ApContext): Promise<OpenPurchase[]> {
  const rows = await prisma.purchase.findMany({
    where: { ...scope(ctx), supplierId, receiptTypeCd: 'P', status: 'APPROVED', openBalance: { gt: 0 } },
    orderBy: [{ purchasedAt: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, purchaseNo: true, purchasedAt: true, totalAmount: true, openBalance: true },
  });
  return rows.map((row) => ({
    purchaseId: row.id,
    purchaseNo: row.purchaseNo,
    purchasedAt: row.purchasedAt,
    totalAmount: row.totalAmount.toFixed(2),
    openBalance: row.openBalance.toFixed(2),
  }));
}

/** Money paid to the supplier that is not allocated to a purchase yet (supplier advance). */
export async function supplierAdvance(supplierId: string, ctx: ApContext): Promise<Decimal> {
  const sum = await prisma.partyPayment.aggregate({
    where: { ...scope(ctx), partyType: 'SUPPLIER', partyId: supplierId },
    _sum: { unallocated: true },
  });
  return new Decimal((sum._sum.unallocated ?? 0).toString());
}

export async function supplierBalance(supplierId: string, ctx: ApContext): Promise<{ owed: Decimal; advance: Decimal; balance: Decimal }> {
  const owedSum = await prisma.purchase.aggregate({
    where: { ...scope(ctx), supplierId, receiptTypeCd: 'P', status: 'APPROVED', openBalance: { gt: 0 } },
    _sum: { openBalance: true },
  });
  const owed = new Decimal((owedSum._sum.openBalance ?? 0).toString());
  const advance = await supplierAdvance(supplierId, ctx);
  return { owed, advance, balance: owed.minus(advance) };
}
