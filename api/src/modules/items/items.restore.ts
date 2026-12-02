/**
 * Catalogue restore from RRA (CMSR-35, RRA #64, test T04): POST /items/selectItems with lastReqDt
 * 20000101000000 (everything RRA holds for the TIN), then one transaction that upserts by itemCd.
 *
 *  - unknown itemCd → created from RRA's fields, syncStatus SENT (RRA already holds it)
 *  - known item in sync (SENT) → every RRA field overwritten
 *  - known item with local changes not yet accepted (PENDING / FAILED) → local fields kept, except the
 *    classification when RRA modified it (rraModYn = Y): RRA's itemClsCd always wins
 *  - then ItemSequence.lastNo = max(current, highest RRA sequence) per prefix, so the next generated
 *    itemCd is max + 1 and never collides with a code RRA holds
 *
 * The VSDC call runs with no DB transaction open (AGENTS §4). Rows that cannot be stored (bad shape,
 * dftPrc ≤ 0, a barcode used by another item) are skipped and reported, never half-written.
 */
import type { Prisma } from '@prisma/client';
import { isVsdcSuccess, type RestoreItemsResultDto } from '@cmsr/shared';
import type { SelectItemsResponse } from '@cmsr/vsdc-types';
import * as auditService from '../../lib/auditService.js';
import { AppError, vsdcResultError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, type TenantContext } from '../../lib/tenant.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import { clientFor } from '../rra/rra.service.js';
import { findSyncDevice, type VsdcCaller } from '../rra/rra.sync.js';
import {
  RESTORE_LAST_REQ_DT,
  SELECT_ITEMS_PATH,
  parseSelectedItem,
  splitItemCode,
  type SelectedItem,
} from './item.vsdc-mapper.js';

export type RestoreContext = TenantContext & { branchId?: string };

/** ItemSequence.prefix is VARCHAR(13). */
const MAX_PREFIX = 13;

export async function restoreFromRra(ctx: RestoreContext, vsdcFor: (device: Parameters<typeof clientFor>[0]) => VsdcCaller = clientFor): Promise<RestoreItemsResultDto> {
  const companyId = requireCompany(ctx);
  const device = await findSyncDevice(prisma, { companyId, branchId: ctx.branchId });
  if (!device) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Initialize a VSDC device first: items are restored through it');

  let response: Awaited<ReturnType<VsdcCaller['call']>>;
  try {
    response = await vsdcFor(device).call<SelectItemsResponse>(SELECT_ITEMS_PATH, { lastReqDt: RESTORE_LAST_REQ_DT });
  } catch (error) {
    if (error instanceof VsdcUnavailableError) throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Try again in a moment.');
    throw error;
  }
  if (!isVsdcSuccess(response.resultCd)) throw vsdcResultError(response.resultCd, response.resultMsg);

  const data = response.data as SelectItemsResponse | null;
  const rawList: unknown[] = response.resultCd === '000' && Array.isArray(data?.itemList) ? data.itemList : [];

  const result: RestoreItemsResultDto = { created: 0, updated: 0, reclassified: 0, skipped: [] };
  const byCode = new Map<string, SelectedItem>();
  const sequences = new Map<string, number>();
  for (const raw of rawList) {
    const parsed = parseSelectedItem(raw);
    const code = parsed.ok ? parsed.item.itemCd : parsed.itemCd;
    // Every code RRA holds reserves its sequence number, even a row we cannot store.
    const split = code ? splitItemCode(code) : null;
    if (split && split.prefix.length <= MAX_PREFIX) sequences.set(split.prefix, Math.max(sequences.get(split.prefix) ?? 0, split.sequence));
    if (!parsed.ok) {
      result.skipped.push({ itemCd: parsed.itemCd, reason: parsed.reason });
      continue;
    }
    byCode.set(parsed.item.itemCd, parsed.item); // the last row of a code wins
  }

  await prisma.$transaction(
    async (tx) => {
      const incoming = [...byCode.values()];
      const existing = new Map(
        (await tx.item.findMany({ where: { companyId, itemCd: { in: incoming.map((item) => item.itemCd) } } })).map((item) => [item.itemCd, item]),
      );
      const barcodes = incoming.map((item) => item.data.barcode).filter((code): code is string => code !== null);
      const barcodeOwner = new Map(
        (await tx.item.findMany({ where: { companyId, barcode: { in: barcodes } }, select: { itemCd: true, barcode: true } })).map((item) => [item.barcode!, item.itemCd]),
      );
      const now = new Date();

      for (const item of incoming) {
        const local = existing.get(item.itemCd);
        const owner = item.data.barcode ? barcodeOwner.get(item.data.barcode) : undefined;
        const takesRraFields = !local || local.syncStatus === 'SENT';
        if (takesRraFields && item.data.barcode && owner && owner !== item.itemCd) {
          result.skipped.push({ itemCd: item.itemCd, reason: `Barcode ${item.data.barcode} is already used by item ${owner}` });
          continue;
        }

        if (!local) {
          await tx.item.create({ data: { companyId, itemCd: item.itemCd, ...item.data, syncStatus: 'SENT', firstSentAt: now, syncError: null } });
          if (item.data.barcode) barcodeOwner.set(item.data.barcode, item.itemCd);
          result.created += 1;
          if (item.rraModified) result.reclassified += 1;
          continue;
        }

        let update: Prisma.ItemUpdateInput | null = null;
        if (local.syncStatus === 'SENT') {
          update = { ...item.data, firstSentAt: local.firstSentAt ?? now, syncError: null };
          if (local.barcode && local.barcode !== item.data.barcode) barcodeOwner.delete(local.barcode);
          if (item.data.barcode) barcodeOwner.set(item.data.barcode, item.itemCd);
        } else if (item.rraModified) {
          update = { itemClsCd: item.data.itemClsCd };
        }
        if (!update) {
          result.skipped.push({ itemCd: item.itemCd, reason: 'Local changes not yet accepted by RRA were kept' });
          continue;
        }
        await tx.item.update({ where: { id: local.id }, data: update });
        result.updated += 1;
        if (item.rraModified && local.itemClsCd !== item.data.itemClsCd) result.reclassified += 1;
      }

      for (const [prefix, lastNo] of sequences) {
        await tx.$executeRaw`
          INSERT INTO "ItemSequence" ("companyId", "prefix", "lastNo") VALUES (${companyId}::uuid, ${prefix}, ${lastNo})
          ON CONFLICT ("companyId", "prefix") DO UPDATE SET "lastNo" = GREATEST("ItemSequence"."lastNo", EXCLUDED."lastNo")`;
      }

      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Item',
        entityId: companyId,
        after: { ...result, received: rawList.length, deviceId: device.id },
        reason: 'Restore items from RRA (/items/selectItems)',
        ip: ctx.ip,
      });
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
  return result;
}
