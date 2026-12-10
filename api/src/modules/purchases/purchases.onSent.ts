import type { OnDeadHandler } from '../../lib/outbox/outbox.processor.js';
import { syncStatusHandler } from '../../lib/outbox/outbox.processor.js';

export const PURCHASE_SOURCE_TYPE = 'PURCHASE';
export const SAVE_PURCHASES_PATH = '/trnsPurchase/savePurchases';

/** savePurchases accepted (000): the purchase is SENT. */
export const markPurchaseSent = syncStatusHandler('Purchase');

/** savePurchases dead after its retries: the purchase is FAILED with the VSDC message. */
export const markPurchaseFailed: OnDeadHandler = async (tx, row, failure) => {
  const message = failure.lastResultCd ? `[${failure.lastResultCd}] ${failure.lastError}` : failure.lastError;
  await tx.purchase.updateMany({ where: { id: row.sourceId }, data: { syncStatus: 'FAILED', syncError: message.slice(0, 500) } });
};
