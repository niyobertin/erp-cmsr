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
  stockIoOutboxId: bigint;
  stockMasterOutboxIds: bigint[];
};

export type StockShortage = { itemId: string; itemCd: string; name: string; available: string; requested: string };

/**
 * Hook called for every IN line after its balance is updated. Empty for now: step 45 (CMSR-48) adds the
 * weighted-average cost here.
 */
export async function onStockIn(_tx: Tx, _line: { itemId: string; warehouseId: string; qty: Decimal; unitPrice: Decimal; balanceBefore: Decimal }): Promise<void> {
  // Intentionally empty until STEP 45 (weighted-average cost).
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

async function writeBalance(tx: Tx, warehouseId: string, itemId: string, qty: Decimal): Promise<void> {
  await tx.$executeRaw`
    UPDATE "StockBalance" SET "qty" = ${qty.toFixed(3)}::numeric, "updatedAt" = now()
    WHERE "itemId" = ${itemId}::uuid AND "warehouseId" = ${warehouseId}::uuid`;
}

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
    .filter((line) => items.get(line.itemId)!.itemTyCd !== 'SERVICE')
    .map((line) => {
      const qty = quantity(line.qty);
      const unitPrice = round2(line.unitPrice);
      if (!qty.greaterThan(0)) throw new AppError(422, 'STOCK_QTY_INVALID', 'Quantities must be greater than 0', { itemId: line.itemId });
      if (unitPrice.isNegative()) throw new AppError(422, 'STOCK_PRICE_INVALID', 'Unit prices cannot be negative', { itemId: line.itemId });
      return { ...line, qty, unitPrice, item: items.get(line.itemId)! };
    });
  if (lines.length === 0) return null;

  const rates = await taxRates(tx, lines.map((line) => line.item.taxTyCd));
  const sarNo = await nextSarNo(tx, branch.id);
  const balances = await lockBalances(tx, warehouse.id, [...new Set(lines.map((line) => line.itemId))]);

  const running = new Map(balances);
  const requested = new Map<string, Decimal>();
  const shortages = new Map<string, StockShortage>();
  const computed = lines.map((line, index) => {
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
    const tax = computeLine({ qty: line.qty, unitPrice: line.unitPrice, taxTyCd: line.item.taxTyCd }, rates);
    return {
      itemSeq: index + 1,
      line,
      before,
      after,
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
        })),
      },
    },
    include: { lines: { orderBy: { itemSeq: 'asc' } } },
  });

  for (const [itemId, qty] of running) await writeBalance(tx, warehouse.id, itemId, qty);
  if (direction === 'IN') {
    for (const row of computed) {
      await onStockIn(tx, { itemId: row.line.itemId, warehouseId: warehouse.id, qty: row.line.qty, unitPrice: row.line.unitPrice, balanceBefore: row.before });
    }
  }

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

  return { movement, stockIoOutboxId, stockMasterOutboxIds };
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
