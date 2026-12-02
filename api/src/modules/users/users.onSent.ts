/**
 * onSent handler for user backups (CMSR-24). Kept apart from users.sync.ts so the worker can import
 * it through `@cmsr/api/jobs` without the API's HTTP code.
 */
import type { OnSentHandler } from '../../lib/outbox/outbox.processor.js';

export const USER_SOURCE_TYPE = 'USER';
export const SAVE_BRANCH_USERS_PATH = '/branches/saveBrancheUsers';

/** Once no message of the user is left to send, the account is in sync with RRA. */
export const markUserSyncedToRra: OnSentHandler = async (tx, row) => {
  const waiting = await tx.outbox.count({
    where: { sourceType: USER_SOURCE_TYPE, sourceId: row.sourceId, status: { in: ['PENDING', 'FAILED'] }, id: { not: row.id } },
  });
  if (waiting === 0) await tx.user.updateMany({ where: { id: row.sourceId }, data: { syncedToRraAt: new Date() } });
};
