/**
 * /items/saveItemComposition (CMSR-37), behind FEATURE_SEND_ITEM_COMPOSITION (false by default, never
 * enabled until RRA confirms the request format).
 *
 * TODO(CMSR-37, RRA confirmation): confirm payload with RRA. VSDC spec v1.0.5 lists the endpoint but
 * gives no field table. The fields below (itemCd, cpstItemCd, cpstQty, regr*) are an assumption based
 * on the endpoint's naming and must be checked against RRA's answer before the flag is turned on.
 */
import type { Item, Prisma } from '@prisma/client';
import type { BomDto } from '@cmsr/shared';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import { SAVE_ITEMS_PATH, vsdcAmount } from './item.vsdc-mapper.js';
import { ITEM_SOURCE_TYPE } from './items.onSent.js';
import { actorOf, itemSyncDeviceId } from './items.sync.js';

export const SAVE_ITEM_COMPOSITION_PATH = '/items/saveItemComposition';
export const ITEM_COMPOSITION_SOURCE_TYPE = 'ITEM_COMPOSITION';

export type SaveItemCompositionLine = {
  itemCd: string;
  cpstItemCd: string;
  cpstQty: number;
  regrNm: string;
  regrId: string;
};

/** One message per component line (tin / bhfId added by the worker). Unconfirmed format, see above. */
export function toSaveItemCompositionReq(parent: Pick<Item, 'itemCd'>, bom: BomDto, actor: { username: string; fullName: string | null }): SaveItemCompositionLine[] {
  return bom.components.map((line) => ({
    itemCd: parent.itemCd,
    cpstItemCd: line.itemCd,
    cpstQty: vsdcAmount(line.qty) as number,
    regrNm: actor.fullName || actor.username,
    regrId: actor.username,
  }));
}

/**
 * Queues the composition after the parent's latest saveItems message (dependsOn: RRA needs the item
 * first). Does nothing without an initialized device.
 */
export async function enqueueItemComposition(tx: Prisma.TransactionClient, parent: Item, bom: BomDto, actorId: string): Promise<number> {
  const deviceId = await itemSyncDeviceId(tx, parent.companyId);
  if (!deviceId) return 0;
  const lastSave = await tx.outbox.findFirst({
    where: { sourceType: ITEM_SOURCE_TYPE, sourceId: parent.id, endpoint: SAVE_ITEMS_PATH },
    orderBy: { id: 'desc' },
    select: { id: true },
  });
  const lines = toSaveItemCompositionReq(parent, bom, await actorOf(tx, actorId));
  for (const line of lines) {
    await enqueue(tx, {
      deviceId,
      endpoint: SAVE_ITEM_COMPOSITION_PATH,
      sourceType: ITEM_COMPOSITION_SOURCE_TYPE,
      sourceId: parent.id,
      payload: line,
      dependsOn: lastSave?.id ?? null,
    });
  }
  return lines.length;
}
