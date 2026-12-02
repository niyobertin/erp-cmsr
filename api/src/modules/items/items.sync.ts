/**
 * Item push to RRA (CMSR-35, RRA #63): POST /items/saveItems through the outbox.
 *
 * Every create, update and (de)activation queues the full item, in the same transaction as the change,
 * to the company's sync device (head office first, then the oldest initialized device). Items are
 * company data and RRA keys them by TIN + itemCd, so one device is enough; sending every item through
 * the same device also keeps them in order. The worker adds tin / bhfId.
 */
import type { Prisma } from '@prisma/client';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import { SAVE_ITEMS_PATH, toSaveItemsReq, type ItemActor, type MappableItem } from './item.vsdc-mapper.js';
import { ITEM_SOURCE_TYPE } from './items.onSent.js';

export { ITEM_SOURCE_TYPE, markItemFailed, markItemSent } from './items.onSent.js';

type Tx = Prisma.TransactionClient;

/** The company's device for item messages, or null when none is initialized yet. */
export async function itemSyncDeviceId(tx: Tx, companyId: string): Promise<string | null> {
  const device = await tx.device.findFirst({
    where: { active: true, initializedAt: { not: null }, branch: { companyId, active: true } },
    select: { id: true },
    orderBy: [{ branch: { isHq: 'desc' } }, { initializedAt: 'asc' }],
  });
  return device?.id ?? null;
}

export async function actorOf(tx: Tx, userId: string): Promise<ItemActor> {
  return tx.user.findUniqueOrThrow({ where: { id: userId }, select: { username: true, fullName: true } });
}

/**
 * Queues the item's current state. The caller sets syncStatus PENDING (and clears syncError) in the
 * same transaction. Returns the outbox id, or null when the company has no initialized device yet (the item stays
 * PENDING; POST /items/:id/resync sends it once a device is initialized).
 */
export async function enqueueItemSave(
  tx: Tx,
  item: MappableItem & { id: string; companyId: string },
  actorId: string,
): Promise<bigint | null> {
  const deviceId = await itemSyncDeviceId(tx, item.companyId);
  if (!deviceId) return null;
  return enqueue(tx, {
    deviceId,
    endpoint: SAVE_ITEMS_PATH,
    sourceType: ITEM_SOURCE_TYPE,
    sourceId: item.id,
    payload: toSaveItemsReq(item, await actorOf(tx, actorId)),
  });
}
