/**
 * Outbox handlers for the customer backup (CMSR-38, RRA #62). Kept apart from customers.sync.ts so the
 * worker can import them through `@cmsr/api/jobs` without the API's HTTP code.
 *
 *  - SENT (resultCd 000/001): once no other message of the customer is waiting, syncStatus SENT (null
 *    when the TIN was removed meanwhile: the last message deactivated the old record at RRA).
 *  - DEAD: syncStatus FAILED with the last VSDC error. The next edit queues the customer again.
 */
import type { OnDeadHandler, OnSentHandler } from '../../lib/outbox/outbox.processor.js';

export const CUSTOMER_SOURCE_TYPE = 'CUSTOMER';
export const SAVE_BRANCH_CUSTOMERS_PATH = '/branches/saveBrancheCustomers';

export const markCustomerSent: OnSentHandler = async (tx, row) => {
  const waiting = await tx.outbox.count({
    where: { sourceType: CUSTOMER_SOURCE_TYPE, sourceId: row.sourceId, status: { in: ['PENDING', 'FAILED'] }, id: { not: row.id } },
  });
  if (waiting > 0) return;
  await tx.customer.updateMany({ where: { id: row.sourceId, tin: { not: null } }, data: { syncStatus: 'SENT', syncError: null } });
  await tx.customer.updateMany({ where: { id: row.sourceId, tin: null }, data: { syncStatus: null, syncError: null } });
};

export const markCustomerFailed: OnDeadHandler = async (tx, row, failure) => {
  const message = failure.lastResultCd ? `[${failure.lastResultCd}] ${failure.lastError}` : failure.lastError;
  await tx.customer.updateMany({ where: { id: row.sourceId }, data: { syncStatus: 'FAILED', syncError: message.slice(0, 500) } });
};
