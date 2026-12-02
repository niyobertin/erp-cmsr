/**
 * Outbox handlers for stock movements (CMSR-43). Both messages of a movement (saveStockItems and every
 * saveStockMaster) carry sourceType STOCK_MOVEMENT and the movement id, so:
 *  - SENT: once no other message of the movement is waiting, StockMovement.syncStatus = SENT
 *  - DEAD: syncStatus = FAILED with the last VSDC error (shown on the movements page)
 * Kept apart from the service so the worker imports them through `@cmsr/api/jobs`.
 */
import type { OnDeadHandler, OnSentHandler } from '../../lib/outbox/outbox.processor.js';

export const STOCK_MOVEMENT_SOURCE_TYPE = 'STOCK_MOVEMENT';

export const markStockMovementSent: OnSentHandler = async (tx, row) => {
  const waiting = await tx.outbox.count({
    where: { sourceType: STOCK_MOVEMENT_SOURCE_TYPE, sourceId: row.sourceId, status: { in: ['PENDING', 'FAILED', 'DEAD'] }, id: { not: row.id } },
  });
  if (waiting > 0) return;
  // Only the RRA sync columns (the trigger rejects any other change): not a stock change.
   
  await tx.stockMovement.updateMany({ where: { id: row.sourceId }, data: { syncStatus: 'SENT', syncError: null } });
};

export const markStockMovementFailed: OnDeadHandler = async (tx, row, failure) => {
  const message = failure.lastResultCd ? `[${failure.lastResultCd}] ${failure.lastError}` : failure.lastError;
   
  await tx.stockMovement.updateMany({ where: { id: row.sourceId }, data: { syncStatus: 'FAILED', syncError: message.slice(0, 500) } });
};
