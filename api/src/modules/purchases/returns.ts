import type { Prisma, PrismaClient } from '@prisma/client';
import { Prisma as P } from '@prisma/client';

/** Quantity already returned per original itemSeq (returns keep the original's itemSeq). */
export async function returnedQtyBySeq(db: Prisma.TransactionClient | PrismaClient, originalId: string): Promise<Map<number, Prisma.Decimal>> {
  const lines = await db.purchaseLine.findMany({ where: { purchase: { originalPurchaseId: originalId, receiptTypeCd: 'R' } }, select: { itemSeq: true, qty: true } });
  const totals = new Map<number, Prisma.Decimal>();
  for (const line of lines) totals.set(line.itemSeq, (totals.get(line.itemSeq) ?? new P.Decimal(0)).plus(line.qty));
  return totals;
}
