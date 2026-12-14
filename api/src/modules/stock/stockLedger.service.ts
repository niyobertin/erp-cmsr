/**
 * StockLedgerService (CMSR-43, AGENTS §5.8 / §7, RRA #72–#74). The ONLY code that changes stock: an
 * ESLint rule rejects writes to StockBalance anywhere else, and triggers keep the ledger append-only.
 *
 * post(tx, input), inside the caller's transaction:
 *  1. sarTyCd must be an active class-12 code; 01–06 add stock, 11–16 remove it. SERVICE items are skipped
 *  2. sarNo = next StockSequence value of the branch (row-locked upsert: gap-free, rolled back with the tx)
 *  3. per item: the StockBalance row is created if missing and locked (FOR UPDATE, in itemId order so two
 *     movements never deadlock); OUT below zero → 422 INSUFFICIENT_STOCK unless allowNegative
 *  4. movement + lines (balanceAfter per line) are inserted and the balances updated
 *  5. outbox: /stock/saveStockItems (VSDC_STOCK_IO_PATH), then one /stockMaster/saveStockMaster per item
 *     with its final balance, each dependsOn the stock I/O row, so RRA receives them in that order
 *  6. weighted-average cost (CMSR-48): every IN line moves StockBalance.avgCost with nextAverageCost(); every
 *     line stores its unitCost and the avgCost after it, so valuation at any date can be read from the ledger
 */
import { Decimal, quantity, stockDirection, CODE_CLASSES, type StockRegistrationType, type StockSourceType } from '@cmsr/shared';
import type { Item, Prisma, StockMovement, StockMovementLine } from '@prisma/client';
import { Prisma as PrismaNs } from '@prisma/client';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import * as codes from '../rra/codes.service.js';
import { STOCK_MOVEMENT_SOURCE_TYPE } from './stock.onSent.js';
import { computeLine, computeTotals, round2 } from '@cmsr/tax-engine';
import { taxRates } from './stock.tax.js';
import { SAVE_STOCK_MASTER_PATH, toSaveStockItemsReq, toSaveStockMasterReq } from './stock.vsdc-mapper.js';

type Tx = Prisma.TransactionClient;

export type StockLedgerLineInput = {
  itemId: string;
  /** Positive quantity; the direction comes from sarTyCd. */
  qty: Decimal.Value;
  /** VAT-inclusive unit price (cost for adjustments, selling price for sales). */
  unitPrice: Decimal.Value;
  /**
   * Cost per unit of stock coming in (CMSR-48). Defaults by sarTyCd when omitted: purchases (02), imports
   * (01), transfers (04) and processing (05) use unitPrice; returns (03) and adjustments (06) use the
   * current average. Ignored for OUT lines, which always leave at the current average.
   */
  unitCost?: Decimal.Value;
  batchId?: string | null;
  expiryDate?: Date | null;
};

export type StockLedgerInput = {
  branchId: string;
  /** Device whose outbox reports the movement; must belong to the branch and be initialized. */
  deviceId: string;
  warehouseId: string;
  sarTyCd: string;
  registrationType: StockRegistrationType;
  occurredAt: Date;
  sourceType: StockSourceType;
  sourceId?: string | null;
  custTin?: string | null;
  custNm?: string | null;
  custBhfId?: string | null;
  remark?: string | null;
  /** Lets an OUT movement take the balance below zero (e.g. an approved sale that must be recorded). */
  allowNegative?: boolean;
  /** sarNo of the movement this one reverses; defaults to the new sarNo. */
  orgSarNo?: number | null;
  /** The user posting it (regrId / regrNm in the VSDC payloads). */
  userId: string;
  lines: StockLedgerLineInput[];
};

export type PostedStockMovement = {
  movement: StockMovement & { lines: StockMovementLine[] };
  /** unitCost per input line, in input order; null for service lines (they post nothing). */
  lineCosts: (Decimal | null)[];
  stockIoOutboxId: bigint;
  stockMasterOutboxIds: bigint[];
};

export type StockShortage = { itemId: string; itemCd: string; name: string; available: string; requested: string };

/**
 * Weighted-average cost after a stock-in (CMSR-48):
 *   newAvg = (oldQty × oldAvg + qty × unitCost) / (oldQty + qty), rounded half-up to 2 decimals.
 * When there was no stock (oldQty ≤ 0) the new average is the incoming unit cost.
 */
export function nextAverageCost(oldQty: Decimal.Value, oldAvg: Decimal.Value, qty: Decimal.Value, unitCost: Decimal.Value): Decimal {
  const before = new Decimal(oldQty);
  const cost = new Decimal(unitCost);
  if (!before.greaterThan(0)) return round2(cost);
  const value = before.times(oldAvg).plus(new Decimal(qty).times(cost));
  return round2(value.dividedBy(before.plus(qty)));
}

/** Inbound cost per unit when the caller gives none (see StockLedgerLineInput.unitCost). */
function defaultInboundCost(sarTyCd: string, currentAvg: Decimal, unitPrice: Decimal, costPrice: Decimal): Decimal {
  if (sarTyCd === '03' || sarTyCd === '06') {
    if (currentAvg.greaterThan(0)) return currentAvg;
    return sarTyCd === '06' ? unitPrice : costPrice;
  }
  return unitPrice;
}

export function insufficientStock(shortages: StockShortage[]): AppError {
  const first = shortages[0]!;
  const message =
    shortages.length === 1
      ? `Not enough ${first.name} in stock: ${first.available} available, ${first.requested} needed`
      : `Not enough stock for ${shortages.length} items`;
  return new AppError(422, 'INSUFFICIENT_STOCK', message, { lines: shortages });
}

async function nextSarNo(tx: Tx, branchId: string): Promise<number> {
  // One statement takes the row lock (as SELECT … FOR UPDATE would) and increments; a rollback undoes it.
  const rows = await tx.$queryRaw<{ lastSarNo: number }[]>`
    INSERT INTO "StockSequence" ("branchId", "lastSarNo") VALUES (${branchId}::uuid, 1)
    ON CONFLICT ("branchId") DO UPDATE SET "lastSarNo" = "StockSequence"."lastSarNo" + 1
    RETURNING "lastSarNo"`;
  return rows[0]!.lastSarNo;
}

/** Creates missing balance rows and locks the item's rows in itemId order. Returns the current qty per item. */
export async function lockBalances(tx: Tx, warehouseId: string, itemIds: string[]): Promise<Map<string, Decimal>> {
  const sorted = [...itemIds].sort();
  await tx.$executeRaw`
    INSERT INTO "StockBalance" ("itemId", "warehouseId")
    SELECT unnest(${sorted}::uuid[]), ${warehouseId}::uuid
    ON CONFLICT DO NOTHING`;
  const rows = await tx.$queryRaw<{ itemId: string; qty: PrismaNs.Decimal }[]>`
    SELECT "itemId"::text AS "itemId", "qty" FROM "StockBalance"
    WHERE "warehouseId" = ${warehouseId}::uuid AND "itemId" = ANY(${sorted}::uuid[])
    ORDER BY "itemId" FOR UPDATE`;
  return new Map(rows.map((row) => [row.itemId, new Decimal(row.qty.toString())]));
}

async function writeBalance(tx: Tx, warehouseId: string, itemId: string, qty: Decimal, avgCost: Decimal): Promise<void> {
  await tx.$executeRaw`
    UPDATE "StockBalance" SET "qty" = ${qty.toFixed(3)}::numeric, "avgCost" = ${avgCost.toFixed(2)}::numeric, "updatedAt" = now()
    WHERE "itemId" = ${itemId}::uuid AND "warehouseId" = ${warehouseId}::uuid`;
}

/** Current average cost per item of the warehouse (rows already locked by lockBalances). */
async function averageCosts(tx: Tx, warehouseId: string, itemIds: string[]): Promise<Map<string, Decimal>> {
  const rows = await tx.stockBalance.findMany({ where: { warehouseId, itemId: { in: itemIds } }, select: { itemId: true, avgCost: true } });
  return new Map(rows.map((row) => [row.itemId, new Decimal(row.avgCost.toString())]));
}

type BatchRow = { itemId: string; batchNo: string; expiryDate: Date | null; qty: Decimal };

/** Batches with stock of the items, first-expiry-first-out (no expiry last), rows locked. */
async function lockBatches(tx: Tx, warehouseId: string, itemIds: string[]): Promise<Map<string, BatchRow[]>> {
  const map = new Map<string, BatchRow[]>();
  if (itemIds.length === 0) return map;
  const rows = await tx.$queryRaw<{ itemId: string; batchNo: string; expiryDate: Date | null; qty: PrismaNs.Decimal }[]>`
    SELECT "itemId"::text AS "itemId", "batchNo", "expiryDate", "qty" FROM "StockBatch"
    WHERE "warehouseId" = ${warehouseId}::uuid AND "itemId" = ANY(${[...itemIds].sort()}::uuid[]) AND "qty" > 0
    ORDER BY "itemId", "expiryDate" ASC NULLS LAST, "createdAt", "batchNo" FOR UPDATE`;
  for (const row of rows) {
    const list = map.get(row.itemId) ?? [];
    list.push({ itemId: row.itemId, batchNo: row.batchNo, expiryDate: row.expiryDate, qty: new Decimal(row.qty.toString()) });
    map.set(row.itemId, list);
  }
  return map;
}

/** Day in Kigali (UTC+2, no DST) as yyyy-MM-dd. */
function kigaliDay(at: Date): string {
  return new Date(at.getTime() + 2 * 3_600_000).toISOString().slice(0, 10);
}

/** Types that must not take expired stock: sale (11) and outgoing return (12) and transfer (13); 14–16 may write it off. */
const SKIPS_EXPIRED = new Set(['11', '12', '13']);

/** Batch number when stock comes in with an expiry date but no batch number. */
export const autoBatchNo = (expiry: Date): string => `AUTO-${expiry.toISOString().slice(0, 10).replace(/-/g, '')}`;

type BatchDelta = { itemId: string; batchNo: string; expiryDate: Date | null; delta: Decimal };

/** Posts one movement (see the file header). Returns null when every line is a service (nothing to post). */
export async function post(tx: Tx, input: StockLedgerInput): Promise<PostedStockMovement | null> {
  const direction = stockDirection(input.sarTyCd);
  if (!direction) {
    throw new AppError(422, 'STOCK_TYPE_INVALID', `${input.sarTyCd} is not a stock in (01–06) or out (11–16) type`, { field: 'sarTyCd' });
  }
  await codes.assertValid(CODE_CLASSES.STOCK_IO_TYPE, input.sarTyCd, 'sarTyCd', tx);
  if (input.lines.length === 0) throw new AppError(422, 'STOCK_LINES_REQUIRED', 'A stock movement needs at least one line');

  const branch = await tx.branch.findUnique({ where: { id: input.branchId }, select: { id: true, companyId: true } });
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  const device = await tx.device.findFirst({
    where: { id: input.deviceId, branchId: branch.id, active: true, initializedAt: { not: null } },
    select: { id: true },
  });
  if (!device) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'The branch has no initialized VSDC device to report stock movements');
  const warehouse = await tx.warehouse.findFirst({ where: { id: input.warehouseId, branchId: branch.id } });
  if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found', { field: 'warehouseId' });

  const itemIds = [...new Set(input.lines.map((line) => line.itemId))];
  const items = new Map<string, Item>(
    (await tx.item.findMany({ where: { id: { in: itemIds }, companyId: branch.companyId } })).map((item) => [item.id, item]),
  );
  for (const id of itemIds) {
    if (!items.has(id)) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { itemId: id });
  }

  // Services hold no stock: no ledger rows, no RRA stock messages.
  const lines = input.lines
    .map((line, inputIndex) => ({ ...line, inputIndex }))
    .filter((line) => items.get(line.itemId)!.itemTyCd !== 'SERVICE')
    .map((line) => {
      const qty = quantity(line.qty);
      const unitPrice = round2(line.unitPrice);
      if (!qty.greaterThan(0)) throw new AppError(422, 'STOCK_QTY_INVALID', 'Quantities must be greater than 0', { itemId: line.itemId });
      if (unitPrice.isNegative()) throw new AppError(422, 'STOCK_PRICE_INVALID', 'Unit prices cannot be negative', { itemId: line.itemId });
      const unitCost = line.unitCost === undefined ? null : round2(line.unitCost);
      if (unitCost?.isNegative()) throw new AppError(422, 'STOCK_COST_INVALID', 'Unit costs cannot be negative', { itemId: line.itemId });
      return { ...line, qty, unitPrice, unitCost, item: items.get(line.itemId)! };
    });
  if (lines.length === 0) return null;

  const rates = await taxRates(tx, lines.map((line) => line.item.taxTyCd));
  const sarNo = await nextSarNo(tx, branch.id);
  const balances = await lockBalances(tx, warehouse.id, [...new Set(lines.map((line) => line.itemId))]);
  const averages = await averageCosts(tx, warehouse.id, [...balances.keys()]);

  // Expiry-tracked items (CMSR-47): IN lines with an expiry date fill a batch; OUT lines are split over the batches
  // first-expiry-first-out (expired ones skipped for sales), the rest comes from stock without a batch.
  const trackedIds = [...new Set(lines.filter((line) => line.item.trackExpiry).map((line) => line.itemId))];
  const batches = await lockBatches(tx, warehouse.id, trackedIds);
  const unbatched = new Map<string, Decimal>(
    trackedIds.map((id) => {
      const inBatches = (batches.get(id) ?? []).reduce((sum, row) => sum.plus(row.qty), new Decimal(0));
      const free = (balances.get(id) ?? new Decimal(0)).minus(inBatches);
      return [id, free.isNegative() ? new Decimal(0) : free];
    }),
  );
  const today = kigaliDay(input.occurredAt);
  const deltas: BatchDelta[] = [];
  const expandedLines: typeof lines = [];
  for (const line of lines) {
    if (!line.item.trackExpiry) {
      expandedLines.push(line);
      continue;
    }
    if (direction === 'IN') {
      if (line.expiryDate) {
        const batchNo = line.batchId ?? autoBatchNo(line.expiryDate);
        deltas.push({ itemId: line.itemId, batchNo, expiryDate: line.expiryDate, delta: line.qty });
        expandedLines.push({ ...line, batchId: batchNo });
      } else {
        expandedLines.push(line);
      }
      continue;
    }
    const skipExpired = SKIPS_EXPIRED.has(input.sarTyCd);
    const rows = batches.get(line.itemId) ?? [];
    let left = line.qty;
    let expiredHeld = new Decimal(0);
    const parts: typeof lines = [];
    for (const row of rows) {
      if (left.lessThanOrEqualTo(0)) break;
      const expired = row.expiryDate !== null && row.expiryDate.toISOString().slice(0, 10) < today;
      if (expired && skipExpired) {
        expiredHeld = expiredHeld.plus(row.qty);
        continue;
      }
      const take = Decimal.min(left, row.qty);
      if (take.lessThanOrEqualTo(0)) continue;
      row.qty = row.qty.minus(take);
      left = left.minus(take);
      deltas.push({ itemId: line.itemId, batchNo: row.batchNo, expiryDate: row.expiryDate, delta: take.negated() });
      parts.push({ ...line, qty: take, batchId: row.batchNo, expiryDate: row.expiryDate });
    }
    if (left.greaterThan(0)) {
      const free = unbatched.get(line.itemId) ?? new Decimal(0);
      const fromFree = Decimal.min(left, free);
      if (left.greaterThan(fromFree) && expiredHeld.greaterThan(0) && !input.allowNegative) {
        throw new AppError(422, 'STOCK_EXPIRED', `${line.item.name}: ${expiredHeld.toFixed(3)} in stock is past its expiry date and cannot be sold or moved`, {
          itemId: line.itemId,
          expired: expiredHeld.toFixed(3),
        });
      }
      unbatched.set(line.itemId, free.minus(fromFree));
      parts.push({ ...line, qty: left, batchId: null, expiryDate: null });
    }
    expandedLines.push(...parts);
  }

  const running = new Map(balances);
  const requested = new Map<string, Decimal>();
  const shortages = new Map<string, StockShortage>();
  const computed = expandedLines.map((line, index) => {
    const before = running.get(line.itemId) ?? new Decimal(0);
    const after = direction === 'IN' ? before.plus(line.qty) : before.minus(line.qty);
    requested.set(line.itemId, (requested.get(line.itemId) ?? new Decimal(0)).plus(line.qty));
    if (direction === 'OUT' && after.isNegative() && !input.allowNegative) {
      shortages.set(line.itemId, {
        itemId: line.itemId,
        itemCd: line.item.itemCd,
        name: line.item.name,
        available: (balances.get(line.itemId) ?? new Decimal(0)).toFixed(3),
        requested: '',
      });
    }
    running.set(line.itemId, after);
    const currentAvg = averages.get(line.itemId) ?? new Decimal(0);
    const costPrice = new Decimal(line.item.costPrice.toString());
    let unitCost: Decimal;
    let avgAfter: Decimal;
    if (direction === 'IN') {
      unitCost = line.unitCost ?? defaultInboundCost(input.sarTyCd, currentAvg, line.unitPrice, costPrice);
      avgAfter = nextAverageCost(before, currentAvg, line.qty, unitCost);
    } else {
      // Stock leaves at the current average (the item's cost price while none has been built up yet).
      unitCost = currentAvg.greaterThan(0) ? currentAvg : round2(costPrice);
      avgAfter = currentAvg;
    }
    averages.set(line.itemId, avgAfter);
    const tax = computeLine({ qty: line.qty, unitPrice: line.unitPrice, taxTyCd: line.item.taxTyCd }, rates);
    return {
      itemSeq: index + 1,
      line,
      before,
      after,
      unitCost,
      avgAfter,
      taxableAmt: tax.taxableAmt,
      taxAmt: tax.taxAmt,
      totalAmt: tax.totalAmt,
    };
  });
  if (shortages.size > 0) {
    // requested = everything the movement takes of the item, over all its lines.
    throw insufficientStock([...shortages.values()].map((shortage) => ({ ...shortage, requested: requested.get(shortage.itemId)!.toFixed(3) })));
  }

  const totals = computeTotals(
    computed.map((row) => ({ taxTyCd: row.line.item.taxTyCd as 'A' | 'B' | 'C' | 'D', taxableAmt: row.taxableAmt })),
    rates,
  );
  const movement = await tx.stockMovement.create({
    data: {
      companyId: branch.companyId,
      branchId: branch.id,
      warehouseId: warehouse.id,
      deviceId: device.id,
      sarNo,
      orgSarNo: input.orgSarNo ?? sarNo,
      sarTyCd: input.sarTyCd,
      registrationType: input.registrationType,
      occurredAt: input.occurredAt,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      custTin: input.custTin ?? null,
      custNm: input.custNm ?? null,
      custBhfId: input.custBhfId ?? null,
      totTaxblAmt: totals.totTaxblAmt.toFixed(2),
      totTaxAmt: totals.totTaxAmt.toFixed(2),
      totAmt: totals.totAmt.toFixed(2),
      remark: input.remark ?? null,
      createdById: input.userId,
      lines: {
        create: computed.map((row) => ({
          itemSeq: row.itemSeq,
          itemId: row.line.itemId,
          qty: row.line.qty.toFixed(3),
          unitPrice: row.line.unitPrice.toFixed(2),
          taxTyCd: row.line.item.taxTyCd,
          taxableAmt: row.taxableAmt.toFixed(2),
          taxAmt: row.taxAmt.toFixed(2),
          totalAmt: row.totalAmt.toFixed(2),
          batchId: row.line.batchId ?? null,
          expiryDate: row.line.expiryDate ?? null,
          balanceAfter: row.after.toFixed(3),
          unitCost: row.unitCost.toFixed(2),
          avgCostAfter: row.avgAfter.toFixed(2),
        })),
      },
    },
    include: { lines: { orderBy: { itemSeq: 'asc' } } },
  });

  for (const row of deltas) {
    if (row.delta.greaterThan(0)) {
      await tx.$executeRaw`
        INSERT INTO "StockBatch" ("itemId", "warehouseId", "batchNo", "expiryDate", "qty")
        VALUES (${row.itemId}::uuid, ${warehouse.id}::uuid, ${row.batchNo}, ${row.expiryDate}::date, ${row.delta.toFixed(3)}::numeric)
        ON CONFLICT ("itemId", "warehouseId", "batchNo")
        DO UPDATE SET "qty" = "StockBatch"."qty" + EXCLUDED."qty", "expiryDate" = COALESCE("StockBatch"."expiryDate", EXCLUDED."expiryDate"), "updatedAt" = now()`;
    } else {
      await tx.$executeRaw`
        UPDATE "StockBatch" SET "qty" = "qty" + ${row.delta.toFixed(3)}::numeric, "updatedAt" = now()
        WHERE "itemId" = ${row.itemId}::uuid AND "warehouseId" = ${warehouse.id}::uuid AND "batchNo" = ${row.batchNo}`;
    }
  }
  for (const [itemId, qty] of running) await writeBalance(tx, warehouse.id, itemId, qty, averages.get(itemId) ?? new Decimal(0));

  const actor = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { username: true, fullName: true } });
  const stockIoOutboxId = await enqueue(tx, {
    deviceId: device.id,
    endpoint: config.VSDC_STOCK_IO_PATH,
    sourceType: STOCK_MOVEMENT_SOURCE_TYPE,
    sourceId: movement.id,
    payload: toSaveStockItemsReq(
      movement,
      computed.map((row) => ({
        itemSeq: row.itemSeq,
        qty: row.line.qty,
        unitPrice: row.line.unitPrice,
        taxTyCd: row.line.item.taxTyCd,
        taxableAmt: row.taxableAmt,
        taxAmt: row.taxAmt,
        totalAmt: row.totalAmt,
        expiryDate: row.line.expiryDate ?? null,
        item: row.line.item,
      })),
      actor,
    ) as unknown as Prisma.InputJsonValue,
  });

  // One remaining-quantity message per distinct item, in first-appearance order, with its final balance.
  const stockMasterOutboxIds: bigint[] = [];
  const seen = new Set<string>();
  for (const row of computed) {
    if (seen.has(row.line.itemId)) continue;
    seen.add(row.line.itemId);
    stockMasterOutboxIds.push(
      await enqueue(tx, {
        deviceId: device.id,
        endpoint: SAVE_STOCK_MASTER_PATH,
        sourceType: STOCK_MOVEMENT_SOURCE_TYPE,
        sourceId: movement.id,
        dependsOn: stockIoOutboxId,
        payload: toSaveStockMasterReq(row.line.item.itemCd, running.get(row.line.itemId)!, actor) as unknown as Prisma.InputJsonValue,
      }),
    );
  }

  const lineCosts: (Decimal | null)[] = input.lines.map(() => null);
  for (const row of computed) lineCosts[row.line.inputIndex] = row.unitCost;
  return { movement, lineCosts, stockIoOutboxId, stockMasterOutboxIds };
}

/**
 * The branch's device for stock messages (the oldest initialized active device), or 423
 * DEVICE_NOT_INITIALIZED: every stock change must be reported to RRA, so none is posted without one.
 */
export async function branchStockDeviceId(tx: Tx, branchId: string): Promise<string> {
  const device = await tx.device.findFirst({
    where: { branchId, active: true, initializedAt: { not: null } },
    select: { id: true },
    orderBy: { initializedAt: 'asc' },
  });
  if (!device) {
    throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Initialize this branch\'s VSDC device first: every stock change is reported to RRA through it');
  }
  return device.id;
}
