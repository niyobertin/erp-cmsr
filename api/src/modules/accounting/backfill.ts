import type { PrismaClient } from '@prisma/client';
import { accountingHook } from './accounting.hooks.js';
import type { Tx } from './ledger.service.js';

export type BackfillResult = Record<'sales' | 'refunds' | 'purchases' | 'imports' | 'stock' | 'payments' | 'expenses' | 'cash', number>;

/**
 * Journal entries for everything approved before the ledger existed (CMSR-71). Safe to run twice: an event that
 * already has its entry is skipped (unique by company + source type + source id). One transaction per document, so a
 * bad document is reported and does not stop the rest. `companyId` limits the run to one company.
 */
export async function backfillLedger(db: PrismaClient, log: (message: string) => void = () => undefined, companyId?: string): Promise<BackfillResult> {
  const done: BackfillResult = { sales: 0, refunds: 0, purchases: 0, imports: 0, stock: 0, payments: 0, expenses: 0, cash: 0 };
  const run = async (kind: keyof BackfillResult, id: string, post: (tx: Tx) => Promise<void>) => {
    const before = await db.journalEntry.count();
    try {
      await db.$transaction(post);
    } catch (error) {
      log(`${kind} ${id}: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if ((await db.journalEntry.count()) > before) done[kind] += 1;
  };

  for (const row of await db.salesInvoice.findMany({ where: { ...(companyId ? { companyId } : {}), salesType: 'NORMAL', status: { in: ['APPROVED', 'REFUNDED'] } }, orderBy: { confirmedAt: 'asc' }, select: { id: true, receiptType: true } })) {
    if (row.receiptType === 'SALE') await run('sales', row.id, (tx) => accountingHook.postSale(tx, row.id));
    else await run('refunds', row.id, (tx) => accountingHook.postRefund(tx, row.id));
  }
  for (const row of await db.purchase.findMany({ where: { ...(companyId ? { companyId } : {}), status: 'APPROVED' }, orderBy: { purchasedAt: 'asc' }, select: { id: true } })) {
    await run('purchases', row.id, (tx) => accountingHook.postPurchase(tx, row.id));
  }
  for (const row of await db.importItem.findMany({ where: { ...(companyId ? { companyId } : {}), statusCd: '3', landedCost: { not: null } }, select: { id: true } })) {
    await run('imports', row.id, (tx) => accountingHook.postImport(tx, row.id));
  }
  for (const row of await db.stockMovement.findMany({ where: { ...(companyId ? { companyId } : {}), sourceType: { in: ['ADJUSTMENT', 'COUNT'] } }, orderBy: { occurredAt: 'asc' }, select: { id: true } })) {
    await run('stock', row.id, (tx) => accountingHook.postStockMovement(tx, row.id));
  }
  for (const row of await db.partyPayment.findMany({ where: companyId ? { companyId } : {}, orderBy: { paidAt: 'asc' }, select: { id: true } })) {
    await run('payments', row.id, (tx) => accountingHook.postPayment(tx, row.id));
  }
  for (const row of await db.expense.findMany({ where: companyId ? { companyId } : {}, orderBy: { spentAt: 'asc' }, select: { id: true } })) {
    await run('expenses', row.id, (tx) => accountingHook.postExpense(tx, row.id));
  }
  for (const row of await db.cashMovement.findMany({ where: companyId ? { companyId } : {}, orderBy: { occurredAt: 'asc' }, select: { id: true } })) {
    await run('cash', row.id, (tx) => accountingHook.postCashMovement(tx, row.id));
  }
  return done;
}
