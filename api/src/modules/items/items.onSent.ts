/**
 * Outbox handlers for items (CMSR-35). Kept apart from items.sync.ts so the worker can import them
 * through `@cmsr/api/jobs` without the API's HTTP code.
 *
 *  - SENT (resultCd 000/001): once no other message of the item is waiting, syncStatus SENT, the first
 *    acceptance time in firstSentAt (it locks ITEM_LOCKED_FIELDS) and no error.
 *  - DEAD (terminal code or attempts used up): syncStatus FAILED with the last VSDC error, visible in
 *    the items list. A later message of the item (edit, resync) sets PENDING again.
 */
import type { OnDeadHandler, OnSentHandler } from '../../lib/outbox/outbox.processor.js';

export const ITEM_SOURCE_TYPE = 'ITEM';

export const markItemSent: OnSentHandler = async (tx, row) => {
  const waiting = await tx.outbox.count({
    where: { sourceType: ITEM_SOURCE_TYPE, sourceId: row.sourceId, status: { in: ['PENDING', 'FAILED'] }, id: { not: row.id } },
  });
  if (waiting > 0) return;
  const now = new Date();
  await tx.item.updateMany({ where: { id: row.sourceId, firstSentAt: null }, data: { firstSentAt: now } });
  await tx.item.updateMany({ where: { id: row.sourceId }, data: { syncStatus: 'SENT', syncError: null } });
};

export const markItemFailed: OnDeadHandler = async (tx, row, failure) => {
  const message = failure.lastResultCd ? `[${failure.lastResultCd}] ${failure.lastError}` : failure.lastError;
  await tx.item.updateMany({ where: { id: row.sourceId }, data: { syncStatus: 'FAILED', syncError: message.slice(0, 500) } });
};
