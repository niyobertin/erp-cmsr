/**
 * Stock counts, batches / expiry, closing stock by date and low stock (CMSR-47, CIS 7.31).
 *
 *  - open a count: one OPEN count per warehouse; the balances of the items holding stock are snapshotted.
 *  - count: countedQty per item (an item not on the count is added).
 *  - post: for every counted item, difference = countedQty − what the ledger holds NOW (the snapshot plus the movements
 *    since). More → movement 06, less → movement 16, remark "Stock count <no>", through StockLedgerService, so RRA
 *    receives them (saveStockItems + saveStockMaster) like any other movement.
 *  - closing stock at a date = the ledger replayed to the end of that Kigali day (balanceAfter of each item's last line).
 */
import { accountingHook } from '../accounting/accounting.hooks.js';
import { Prisma } from '@prisma/client';
import {
  Decimal,
  addDaysIso,
  kigaliDayStart,
  toKigaliIsoDate,
  type ClosingStockDto,
  type ClosingStockQuery,
  type CreateStockCount,
  type FefoQuery,
  type FefoSuggestionDto,
  type ListBatchesQuery,
  type ListStockCountsQuery,
  type SaveStockCountLines,
  type StockBatchDto,
  type StockCountDetailDto,
  type StockCountDto,
  type StockCountLineDto,
  type StockCountLinesQuery,
  type LowStockRowDto,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { StockContext } from './stock.service.js';
import * as ledger from './stockLedger.service.js';
import { resolveWarehouse } from './warehouses.service.js';

const d3 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const dec = (value: Prisma.Decimal | string | number) => new Decimal(value.toString());

const countInclude = { lines: { select: { countedQty: true, difference: true, unitCost: true } } } satisfies Prisma.StockCountInclude;
type CountRow = Prisma.StockCountGetPayload<{ include: typeof countInclude }>;

async function names(ids: string[]): Promise<Map<string, string>> {
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true, fullName: true } });
  return new Map(users.map((user) => [user.id, user.fullName || user.username]));
}

async function toDtos(rows: CountRow[], ctx: StockContext): Promise<StockCountDto[]> {
  const people = await names([...new Set(rows.flatMap((row) => [row.createdById, ...(row.postedById ? [row.postedById] : [])]))]);
  const warehouses = new Map((await prisma.warehouse.findMany({ where: { branchId: ctx.branchId }, select: { id: true, name: true } })).map((w) => [w.id, w.name]));
  const sarNos = new Map<string, number[]>();
  const posted = rows.filter((row) => row.status === 'POSTED');
  if (posted.length) {
    const movements = await prisma.stockMovement.findMany({
      where: { branchId: ctx.branchId, sourceType: 'COUNT', sourceId: { in: posted.map((row) => row.id) } },
      select: { sourceId: true, sarNo: true },
      orderBy: { sarNo: 'asc' },
    });
    for (const movement of movements) sarNos.set(movement.sourceId!, [...(sarNos.get(movement.sourceId!) ?? []), movement.sarNo]);
  }
  return rows.map((row) => ({
    id: row.id,
    countNo: row.countNo,
    status: row.status,
    warehouseId: row.warehouseId,
    warehouseName: warehouses.get(row.warehouseId) ?? '',
    note: row.note,
    snapshotAt: row.snapshotAt.toISOString(),
    createdBy: people.get(row.createdById) ?? '',
    createdAt: row.createdAt.toISOString(),
    postedBy: row.postedById ? (people.get(row.postedById) ?? '') : null,
    postedAt: row.postedAt?.toISOString() ?? null,
    lineCount: row.lines.length,
    countedCount: row.lines.filter((line) => line.countedQty !== null).length,
    varianceValue: d2(row.lines.reduce((sum, line) => (line.difference === null ? sum : sum.plus(dec(line.difference).times(dec(line.unitCost ?? 0)))), new Decimal(0))),
    sarNos: sarNos.get(row.id) ?? [],
  }));
}

export async function listCounts(query: ListStockCountsQuery, ctx: StockContext) {
  const where: Prisma.StockCountWhereInput = { companyId: ctx.companyId!, branchId: ctx.branchId, ...(query.status ? { status: query.status } : {}) };
  const [rows, total] = await Promise.all([
    prisma.stockCount.findMany({ where, include: countInclude, orderBy: { countNo: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.stockCount.count({ where }),
  ]);
  return { data: await toDtos(rows, ctx), page: query.page, pageSize: query.pageSize, total };
}

/** Detail with lines. For an OPEN count the expected quantity is the live balance. */
export async function getCount(id: string, ctx: StockContext, query?: StockCountLinesQuery): Promise<StockCountDetailDto> {
  const row = await prisma.stockCount.findFirst({ where: { id, companyId: ctx.companyId!, branchId: ctx.branchId }, include: countInclude });
  if (!row) throw new AppError(404, 'COUNT_NOT_FOUND', 'Stock count not found');
  const dto = (await toDtos([row], ctx))[0]!;
  const q = query?.q;
  const lines = await prisma.stockCountLine.findMany({
    where: {
      countId: id,
      ...(query?.countedOnly ? { countedQty: { not: null } } : {}),
      ...(q ? { item: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { itemCd: { contains: q, mode: 'insensitive' } }, { barcode: q }] } } : {}),
    },
    include: { item: { select: { itemCd: true, name: true, barcode: true, costPrice: true } } },
    orderBy: { item: { name: 'asc' } },
  });
  const balances =
    row.status === 'OPEN'
      ? new Map(
          (await prisma.stockBalance.findMany({ where: { warehouseId: row.warehouseId, itemId: { in: lines.map((line) => line.itemId) } }, select: { itemId: true, qty: true, avgCost: true } })).map((b) => [b.itemId, b]),
        )
      : new Map();
  const dtoLines: StockCountLineDto[] = lines.map((line) => {
    const live = balances.get(line.itemId);
    const expected = row.status === 'POSTED' ? dec(line.expectedQty ?? 0) : dec(live?.qty ?? 0);
    const avg = live && dec(live.avgCost).greaterThan(0) ? dec(live.avgCost) : dec(line.item.costPrice);
    const unitCost = row.status === 'POSTED' ? dec(line.unitCost ?? 0) : avg;
    const difference = line.countedQty === null ? null : dec(line.countedQty).minus(expected);
    return {
      itemId: line.itemId,
      itemCd: line.item.itemCd,
      itemName: line.item.name,
      barcode: line.item.barcode,
      systemQty: d3(line.systemQty.toString()),
      countedQty: line.countedQty === null ? null : d3(line.countedQty.toString()),
      expectedQty: d3(expected),
      difference: difference === null ? null : d3(difference),
      unitCost: d2(unitCost),
      varianceValue: difference === null ? null : d2(difference.times(unitCost)),
    };
  });
  // The header's variance for an OPEN count is estimated from the live balances (all counted lines).
  if (row.status === 'OPEN') {
    const all = await prisma.stockCountLine.findMany({ where: { countId: id, countedQty: { not: null } }, include: { item: { select: { costPrice: true } } } });
    const live = new Map((await prisma.stockBalance.findMany({ where: { warehouseId: row.warehouseId, itemId: { in: all.map((l) => l.itemId) } }, select: { itemId: true, qty: true, avgCost: true } })).map((b) => [b.itemId, b]));
    dto.varianceValue = d2(
      all.reduce((sum, line) => {
        const b = live.get(line.itemId);
        const cost = b && dec(b.avgCost).greaterThan(0) ? dec(b.avgCost) : dec(line.item.costPrice);
        return sum.plus(dec(line.countedQty!).minus(dec(b?.qty ?? 0)).times(cost));
      }, new Decimal(0)),
    );
  }
  return { ...dto, lines: dtoLines };
}

export async function createCount(input: CreateStockCount, ctx: StockContext): Promise<StockCountDetailDto> {
  const companyId = ctx.companyId;
  if (!companyId) throw new AppError(403, 'COMPANY_REQUIRED', 'Create or join an organisation first');
  const id = await prisma.$transaction(async (tx) => {
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.warehouseId);
    const open = await tx.stockCount.findFirst({ where: { branchId: ctx.branchId, warehouseId: warehouse.id, status: 'OPEN' }, select: { countNo: true } });
    if (open) throw new AppError(409, 'COUNT_ALREADY_OPEN', `Count #${open.countNo} is still open for ${warehouse.name}: post it first`, { countNo: open.countNo });
    const seq = await tx.$queryRaw<{ lastNo: number }[]>`
      INSERT INTO "StockCountSequence" ("branchId", "lastNo") VALUES (${ctx.branchId}::uuid, 1)
      ON CONFLICT ("branchId") DO UPDATE SET "lastNo" = "StockCountSequence"."lastNo" + 1 RETURNING "lastNo"`;
    const balances = await tx.stockBalance.findMany({
      where: { warehouseId: warehouse.id, qty: { not: 0 }, item: { companyId, itemTyCd: { not: 'SERVICE' }, active: true } },
      select: { itemId: true, qty: true },
    });
    const count = await tx.stockCount.create({
      data: {
        companyId,
        branchId: ctx.branchId,
        warehouseId: warehouse.id,
        countNo: seq[0]!.lastNo,
        note: input.note ?? null,
        createdById: ctx.userId,
        lines: { create: balances.map((balance) => ({ itemId: balance.itemId, systemQty: balance.qty.toString() })) },
      },
    });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'StockCount', entityId: count.id, after: { countNo: count.countNo, warehouseId: warehouse.id, lines: balances.length }, ip: ctx.ip });
    return count.id;
  });
  return getCount(id, ctx);
}

export async function saveLines(id: string, input: SaveStockCountLines, ctx: StockContext): Promise<StockCountDetailDto> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "StockCount" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const count = await tx.stockCount.findFirst({ where: { id, companyId: ctx.companyId!, branchId: ctx.branchId } });
    if (!count) throw new AppError(404, 'COUNT_NOT_FOUND', 'Stock count not found');
    if (count.status !== 'OPEN') throw new AppError(409, 'COUNT_POSTED', 'This count is already posted');
    const seen = new Set<string>();
    for (const line of input.lines) {
      if (seen.has(line.itemId)) throw new AppError(422, 'DUPLICATE_LINE', 'An item is listed twice', { itemId: line.itemId });
      seen.add(line.itemId);
    }
    const items = await tx.item.findMany({ where: { id: { in: [...seen] }, companyId: ctx.companyId! }, select: { id: true, name: true, itemTyCd: true } });
    const byId = new Map(items.map((item) => [item.id, item]));
    const balances = new Map((await tx.stockBalance.findMany({ where: { warehouseId: count.warehouseId, itemId: { in: [...seen] } }, select: { itemId: true, qty: true } })).map((b) => [b.itemId, b.qty]));
    for (const line of input.lines) {
      const item = byId.get(line.itemId);
      if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { itemId: line.itemId });
      if (item.itemTyCd === 'SERVICE') throw new AppError(422, 'SERVICE_HAS_NO_STOCK', `${item.name} is a service and holds no stock`, { itemId: line.itemId });
      await tx.stockCountLine.upsert({
        where: { countId_itemId: { countId: id, itemId: line.itemId } },
        create: { countId: id, itemId: line.itemId, systemQty: (balances.get(line.itemId) ?? 0).toString(), countedQty: d3(line.countedQty) },
        update: { countedQty: d3(line.countedQty) },
      });
    }
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'StockCount', entityId: id, after: { counted: input.lines.length }, ip: ctx.ip });
  });
  return getCount(id, ctx);
}

export async function postCount(id: string, ctx: StockContext): Promise<StockCountDetailDto> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "StockCount" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const count = await tx.stockCount.findFirst({
      where: { id, companyId: ctx.companyId!, branchId: ctx.branchId },
      include: { lines: { where: { countedQty: { not: null } }, include: { item: { select: { costPrice: true, name: true } } } } },
    });
    if (!count) throw new AppError(404, 'COUNT_NOT_FOUND', 'Stock count not found');
    if (count.status !== 'OPEN') throw new AppError(409, 'COUNT_POSTED', 'This count is already posted');
    if (count.lines.length === 0) throw new AppError(422, 'COUNT_EMPTY', 'Count at least one item before posting');

    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    // The live balances, locked: nothing can move these items until this transaction ends.
    const live = await ledger.lockBalances(tx, count.warehouseId, count.lines.map((line) => line.itemId));
    const averages = new Map((await tx.stockBalance.findMany({ where: { warehouseId: count.warehouseId, itemId: { in: count.lines.map((l) => l.itemId) } }, select: { itemId: true, avgCost: true } })).map((b) => [b.itemId, dec(b.avgCost)]));
    const remark = `Stock count ${count.countNo}`;
    const more: { itemId: string; qty: string; unitPrice: string }[] = [];
    const less: { itemId: string; qty: string; unitPrice: string }[] = [];
    for (const line of count.lines) {
      const expected = live.get(line.itemId) ?? new Decimal(0);
      const difference = dec(line.countedQty!).minus(expected);
      const avg = averages.get(line.itemId) ?? new Decimal(0);
      const unitCost = avg.greaterThan(0) ? avg : dec(line.item.costPrice);
      await tx.stockCountLine.update({ where: { id: line.id }, data: { expectedQty: d3(expected), difference: d3(difference), unitCost: d2(unitCost) } });
      if (difference.greaterThan(0)) more.push({ itemId: line.itemId, qty: d3(difference), unitPrice: d2(unitCost) });
      else if (difference.lessThan(0)) less.push({ itemId: line.itemId, qty: d3(difference.abs()), unitPrice: d2(unitCost) });
    }
    for (const [sarTyCd, lines] of [['06', more], ['16', less]] as const) {
      if (lines.length === 0) continue;
      const posted = await ledger.post(tx, {
        branchId: ctx.branchId,
        deviceId,
        warehouseId: count.warehouseId,
        sarTyCd,
        registrationType: 'M',
        occurredAt: new Date(),
        sourceType: 'COUNT',
        sourceId: count.id,
        remark,
        userId: ctx.userId,
        lines,
      });
      if (posted) await accountingHook.postStockMovement(tx, posted.movement.id);
    }
    await tx.stockCount.update({ where: { id }, data: { status: 'POSTED', postedById: ctx.userId, postedAt: new Date() } });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'StockCount', entityId: id, after: { posted: true, increases: more.length, decreases: less.length }, ip: ctx.ip });
  });
  return getCount(id, ctx);
}

/* ---------- Closing stock by date ---------- */

export async function closingStock(query: ClosingStockQuery, ctx: StockContext): Promise<ClosingStockDto> {
  if (query.warehouseId) {
    const found = await prisma.warehouse.findFirst({ where: { id: query.warehouseId, branchId: ctx.branchId } });
    if (!found) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found', { field: 'warehouseId' });
  }
  const end = kigaliDayStart(addDaysIso(query.date, 1));
  const warehouseFilter = query.warehouseId ? Prisma.sql`AND m."warehouseId" = ${query.warehouseId}::uuid` : Prisma.empty;
  const rows = await prisma.$queryRaw<
    { itemId: string; itemCd: string; name: string; warehouseId: string; warehouseName: string; qty: Prisma.Decimal; avgCost: Prisma.Decimal }[]
  >`
    SELECT * FROM (
      SELECT DISTINCT ON (l."itemId", m."warehouseId")
             i."id"::text AS "itemId", i."itemCd", i."name", w."id"::text AS "warehouseId", w."name" AS "warehouseName",
             l."balanceAfter" AS "qty", l."avgCostAfter" AS "avgCost"
      FROM "StockMovementLine" l
      JOIN "StockMovement" m ON m."id" = l."movementId"
      JOIN "Item" i ON i."id" = l."itemId"
      JOIN "Warehouse" w ON w."id" = m."warehouseId"
      WHERE m."branchId" = ${ctx.branchId}::uuid AND i."companyId" = ${ctx.companyId!}::uuid ${warehouseFilter} AND m."occurredAt" < ${end}
      ORDER BY l."itemId", m."warehouseId", m."occurredAt" DESC, m."sarNo" DESC, l."itemSeq" DESC
    ) last WHERE last."qty" <> 0
    ORDER BY last."name", last."itemCd", last."warehouseName"`;
  let total = new Decimal(0);
  const data = rows.map((row) => {
    const value = dec(row.qty).times(dec(row.avgCost));
    total = total.plus(value);
    return { itemId: row.itemId, itemCd: row.itemCd, itemName: row.name, warehouseId: row.warehouseId, warehouseName: row.warehouseName, qty: d3(row.qty.toString()), avgCost: d2(row.avgCost.toString()), value: d2(value) };
  });
  return { date: query.date, totalValue: d2(total), rows: data };
}

/* ---------- Batches, FEFO and low stock ---------- */

const daysBetween = (fromIso: string, toDate: Date): number => Math.round((Date.UTC(+toDate.toISOString().slice(0, 4), +toDate.toISOString().slice(5, 7) - 1, +toDate.toISOString().slice(8, 10)) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);

export async function listBatches(query: ListBatchesQuery, ctx: StockContext): Promise<StockBatchDto[]> {
  const today = toKigaliIsoDate();
  const where: Prisma.StockBatchWhereInput = {
    qty: { gt: 0 },
    ...(query.itemId ? { itemId: query.itemId } : {}),
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
  };
  const warehouses = await prisma.warehouse.findMany({ where: { branchId: ctx.branchId }, select: { id: true, name: true } });
  const wh = new Map(warehouses.map((w) => [w.id, w.name]));
  where.warehouseId = query.warehouseId ? { equals: query.warehouseId } : { in: [...wh.keys()] };
  if (query.warehouseId && !wh.has(query.warehouseId)) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found', { field: 'warehouseId' });
  if (query.expiringWithinDays !== undefined) where.expiryDate = { not: null, lte: new Date(`${addDaysIso(today, query.expiringWithinDays)}T00:00:00Z`) };
  const rows = await prisma.stockBatch.findMany({
    where,
    orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { batchNo: 'asc' }],
    take: 1000,
  });
  const items = new Map(
    (await prisma.item.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.itemId))] }, companyId: ctx.companyId! }, select: { id: true, itemCd: true, name: true } })).map((item) => [item.id, item]),
  );
  return rows.filter((row) => items.has(row.itemId)).map((row) => ({
    itemId: row.itemId,
    itemCd: items.get(row.itemId)!.itemCd,
    itemName: items.get(row.itemId)!.name,
    warehouseId: row.warehouseId,
    warehouseName: wh.get(row.warehouseId) ?? '',
    batchNo: row.batchNo,
    expiryDate: row.expiryDate ? row.expiryDate.toISOString().slice(0, 10) : null,
    qty: d3(row.qty.toString()),
    daysLeft: row.expiryDate ? daysBetween(today, row.expiryDate) : null,
  }));
}

/** Which batches a till should take from: earliest expiry first, expired ones left out. */
export async function fefoSuggestion(query: FefoQuery, ctx: StockContext): Promise<FefoSuggestionDto> {
  const item = await prisma.item.findFirst({ where: { id: query.itemId, companyId: ctx.companyId! }, select: { id: true, trackExpiry: true } });
  if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found');
  if (!item.trackExpiry) return { itemId: item.id, trackExpiry: false, batches: [] };
  const warehouse = await resolveWarehouse(prisma, ctx.branchId, null);
  const batches = await listBatches({ itemId: item.id, warehouseId: warehouse.id }, ctx);
  return {
    itemId: item.id,
    trackExpiry: true,
    batches: batches.filter((batch) => batch.daysLeft === null || batch.daysLeft >= 0).map(({ batchNo, expiryDate, qty, daysLeft }) => ({ batchNo, expiryDate, qty, daysLeft })),
  };
}

export async function lowStock(warehouseId: string | undefined, ctx: StockContext): Promise<LowStockRowDto[]> {
  const rows = await prisma.stockBalance.findMany({
    where: {
      warehouse: { branchId: ctx.branchId, ...(warehouseId ? { id: warehouseId } : {}) },
      item: { companyId: ctx.companyId!, active: true, itemTyCd: { not: 'SERVICE' }, safetyQty: { not: null } },
    },
    include: { item: { select: { itemCd: true, name: true, safetyQty: true } }, warehouse: { select: { name: true } } },
  });
  return rows
    .filter((row) => dec(row.qty).lessThan(dec(row.item.safetyQty!)))
    .map((row) => ({
      itemId: row.itemId,
      itemCd: row.item.itemCd,
      itemName: row.item.name,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      qty: d3(row.qty.toString()),
      safetyQty: d3(row.item.safetyQty!.toString()),
      shortBy: d3(dec(row.item.safetyQty!).minus(dec(row.qty))),
    }))
    .sort((a, b) => a.itemName.localeCompare(b.itemName));
}
