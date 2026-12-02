/**
 * Supplier → item mapping (CMSR-41). The RRA purchase inbox (step 46) calls resolve() for every
 * purchase line; once a line was mapped by hand (upsert), the next purchase from the same supplier
 * maps that supplier item code automatically. All functions run in the caller's transaction.
 */
import type { Prisma } from '@prisma/client';
import type { SupplierItemMapDto } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';

type Tx = Prisma.TransactionClient;

/** Our item for this supplier item code, or null when it was never mapped. */
export async function resolve(tx: Tx, supplierId: string, supplierItemCd: string): Promise<string | null> {
  const row = await tx.supplierItemMap.findUnique({
    where: { supplierId_supplierItemCd: { supplierId, supplierItemCd: supplierItemCd.trim() } },
    select: { itemId: true },
  });
  return row?.itemId ?? null;
}

/**
 * Maps (or re-maps) a supplier item code to one of our items. The item must belong to the supplier's
 * company (422 ITEM_INVALID otherwise). Returns the previous itemId (null when new) for the audit diff.
 */
export async function upsert(
  tx: Tx,
  input: { supplierId: string; companyId: string; supplierItemCd: string; itemId: string },
): Promise<{ previousItemId: string | null }> {
  const item = await tx.item.findFirst({ where: { id: input.itemId, companyId: input.companyId }, select: { id: true } });
  if (!item) throw new AppError(422, 'ITEM_INVALID', 'Choose one of your items', { field: 'itemId' });
  const supplierItemCd = input.supplierItemCd.trim();
  const key = { supplierId_supplierItemCd: { supplierId: input.supplierId, supplierItemCd } };
  const before = await tx.supplierItemMap.findUnique({ where: key, select: { itemId: true } });
  await tx.supplierItemMap.upsert({
    where: key,
    create: { supplierId: input.supplierId, supplierItemCd, itemId: input.itemId },
    update: { itemId: input.itemId },
  });
  return { previousItemId: before?.itemId ?? null };
}

export async function list(db: Pick<Tx, 'supplierItemMap'>, supplierId: string): Promise<SupplierItemMapDto[]> {
  const rows = await db.supplierItemMap.findMany({
    where: { supplierId },
    include: { item: { select: { itemCd: true, name: true, active: true } } },
    orderBy: { supplierItemCd: 'asc' },
  });
  return rows.map((row) => ({
    supplierItemCd: row.supplierItemCd,
    itemId: row.itemId,
    itemCd: row.item.itemCd,
    itemName: row.item.name,
    itemActive: row.item.active,
    updatedAt: row.updatedAt.toISOString(),
  }));
}
