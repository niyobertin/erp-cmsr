import type { OnDeadHandler } from '../../lib/outbox/outbox.processor.js';
import { syncStatusHandler } from '../../lib/outbox/outbox.processor.js';

export const IMPORT_SOURCE_TYPE = 'IMPORT_ITEM';
export const UPDATE_IMPORT_ITEMS_PATH = '/imports/updateImportItems';

/** updateImportItems accepted (000): RRA has our approval / cancellation. */
export const markImportSent = syncStatusHandler('ImportItem');

/** updateImportItems dead after its retries: the row shows FAILED with the VSDC message, so someone can act on it. */
export const markImportFailed: OnDeadHandler = async (tx, row, failure) => {
  const message = failure.lastResultCd ? `[${failure.lastResultCd}] ${failure.lastError}` : failure.lastError;
  await tx.$executeRaw`UPDATE "ImportItem" SET "syncStatus" = 'FAILED', "syncError" = ${message.slice(0, 500)} WHERE "id"::text = ${row.sourceId}`;
};
