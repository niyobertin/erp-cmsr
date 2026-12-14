/**
 * Inter-branch stock transfers (CMSR-46, RRA #72 #74).
 *
 *  - send: the sender's branch posts an OUT movement 13 (Outgoing - Stock Movement) with custTin = own TIN and
 *    custBhfId = the receiving branch, at the average cost; the transfer is SENT.
 *  - receive: the receiving branch confirms quantities with an IN movement 04 (Incoming - Stock Movement) at the
 *    SENDER's unit cost. RECEIVED when everything arrived, DISCREPANCY when a line is short (recorded per line).
 *  - both movements reach RRA as saveStockItems + saveStockMaster through StockLedgerService.
 *  - sync: the worker asks /stock/selectStockItems for the receiving branch and marks the transfers RRA lists for it.
 */
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  Decimal,
  INITIAL_LAST_REQ_DT,
  describeVsdcResult,
  isVsdcSuccess,
  toVsdcDateTime,
  type CreateTransfer,
  type ListTransfersQuery,
  type ReceiveTransfer,
  type StockTransferDto,
  type StockTransferListDto,
  type TransferDestinationDto,
  type TransferStatus,
  type TransferSyncDto,
} from '@cmsr/shared';
import { z } from 'zod';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { VsdcCaller } from '../rra/rra.sync.js';
import type { StockContext } from './stock.service.js';
import * as ledger from './stockLedger.service.js';
import { resolveWarehouse } from './warehouses.service.js';

export const SELECT_STOCK_ITEMS_PATH = '/stock/selectStockItems';
const syncKey = (branchId: string) => `stockMoves:${branchId}`;
const d3 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

const include = {
  lines: { include: { item: { select: { itemCd: true, name: true } } }, orderBy: { item: { name: 'asc' as const } } },
} satisfies Prisma.StockTransferInclude;
type TransferRow = Prisma.StockTransferGetPayload<{ include: typeof include }>;

async function toDtos(rows: TransferRow[]): Promise<StockTransferDto[]> {
  const branchIds = [...new Set(rows.flatMap((row) => [row.fromBranchId, row.toBranchId]))];
  const branches = new Map((await prisma.branch.findMany({ where: { id: { in: branchIds } }, select: { id: true, name: true } })).map((b) => [b.id, b.name]));
  const userIds = [...new Set(rows.flatMap((row) => [row.createdById, ...(row.receivedById ? [row.receivedById] : [])]))];
  const users = new Map((await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, username: true, fullName: true } })).map((u) => [u.id, u.fullName || u.username]));
  const movements = new Map((await prisma.stockMovement.findMany({ where: { id: { in: rows.map((row) => row.outMovementId) } }, select: { id: true, sarNo: true } })).map((m) => [m.id, m.sarNo]));
  return rows.map((row) => {
    const lines = row.lines.map((line) => ({
      itemId: line.itemId,
      itemCd: line.item.itemCd,
      itemName: line.item.name,
      sentQty: line.sentQty.toFixed(3),
      receivedQty: line.receivedQty === null ? null : line.receivedQty.toFixed(3),
      difference: line.receivedQty === null ? null : d3(new Decimal(line.sentQty.toString()).minus(line.receivedQty.toString())),
      unitCost: line.unitCost.toFixed(2),
    }));
    return {
      id: row.id,
      status: row.status,
      fromBranchId: row.fromBranchId,
      fromBranchName: branches.get(row.fromBranchId) ?? '',
      toBranchId: row.toBranchId,
      toBranchName: branches.get(row.toBranchId) ?? '',
      sarNo: movements.get(row.outMovementId) ?? 0,
      note: row.note,
      createdBy: users.get(row.createdById) ?? '',
      createdAt: row.createdAt.toISOString(),
      receivedBy: row.receivedById ? (users.get(row.receivedById) ?? '') : null,
      receivedAt: row.receivedAt?.toISOString() ?? null,
      seenOnRraAt: row.seenOnRraAt?.toISOString() ?? null,
      lines,
      hasDiscrepancy: lines.some((line) => line.difference !== null && new Decimal(line.difference).greaterThan(0)),
    };
  });
}

/** The company's other branches a transfer can go to. */
export async function listDestinations(ctx: StockContext): Promise<TransferDestinationDto[]> {
  const companyId = ctx.companyId!;
  const branches = await prisma.branch.findMany({ where: { companyId, active: true, id: { not: ctx.branchId } }, orderBy: { bhfId: 'asc' }, select: { id: true, bhfId: true, name: true } });
  return branches;
}

export async function createTransfer(input: CreateTransfer, ctx: StockContext): Promise<StockTransferDto> {
  const companyId = ctx.companyId;
  if (!companyId) throw new AppError(403, 'COMPANY_REQUIRED', 'Create or join an organisation first');
  if (input.toBranchId === ctx.branchId) throw new AppError(422, 'TRANSFER_SAME_BRANCH', 'Choose another branch: a branch cannot send stock to itself', { field: 'toBranchId' });
  const id = await prisma.$transaction(async (tx) => {
    const [company, destination] = await Promise.all([
      tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { tin: true, tradeName: true } }),
      tx.branch.findFirst({ where: { id: input.toBranchId, companyId } }),
    ]);
    if (!destination) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Receiving branch not found', { field: 'toBranchId' });
    if (!destination.active) throw new AppError(422, 'BRANCH_INACTIVE', `${destination.name} is deactivated`, { field: 'toBranchId' });
    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.fromWarehouseId);
    const items = await tx.item.findMany({ where: { id: { in: input.lines.map((line) => line.itemId) }, companyId } });
    const byId = new Map(items.map((item) => [item.id, item]));
    input.lines.forEach((line, index) => {
      const item = byId.get(line.itemId);
      if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { field: `lines.${index}.itemId` });
      if (item.itemTyCd === 'SERVICE') throw new AppError(422, 'SERVICE_HAS_NO_STOCK', `${item.name} is a service and holds no stock`, { field: `lines.${index}.itemId` });
    });
    const balances = await tx.stockBalance.findMany({ where: { warehouseId: warehouse.id, itemId: { in: items.map((item) => item.id) } }, select: { itemId: true, avgCost: true } });
    const avg = new Map(balances.map((row) => [row.itemId, row.avgCost]));
    const cost = (itemId: string) => {
      const average = avg.get(itemId);
      return average && average.greaterThan(0) ? average : byId.get(itemId)!.costPrice;
    };

    const transferId = crypto.randomUUID();
    const posted = await ledger.post(tx, {
      branchId: ctx.branchId,
      deviceId,
      warehouseId: warehouse.id,
      sarTyCd: '13',
      registrationType: 'M',
      occurredAt: new Date(),
      sourceType: 'TRANSFER',
      sourceId: transferId,
      custTin: company.tin,
      custNm: company.tradeName.slice(0, 60),
      custBhfId: destination.bhfId,
      remark: `TRANSFER ${transferId}`,
      allowNegative: false,
      userId: ctx.userId,
      lines: input.lines.map((line) => ({ itemId: line.itemId, qty: line.qty, unitPrice: cost(line.itemId).toString() })),
    });
    if (!posted) throw new AppError(422, 'SERVICE_HAS_NO_STOCK', 'Services hold no stock');
    const row = await tx.stockTransfer.create({
      data: {
        id: transferId,
        companyId,
        fromBranchId: ctx.branchId,
        toBranchId: destination.id,
        fromWarehouseId: warehouse.id,
        outMovementId: posted.movement.id,
        note: input.note ?? null,
        createdById: ctx.userId,
        lines: {
          create: input.lines.map((line, index) => ({
            itemId: line.itemId,
            sentQty: d3(line.qty),
            // What the goods cost the sender when they left (the movement's own line cost): the receiver books them at it.
            unitCost: d2(posted.lineCosts[index] ?? cost(line.itemId).toString()),
          })),
        },
      },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'StockTransfer',
      entityId: row.id,
      after: { toBranchId: destination.id, sarNo: posted.movement.sarNo, lines: input.lines.length },
      ip: ctx.ip,
    });
    return row.id;
  });
  return getTransfer(id, ctx);
}

export async function receiveTransfer(id: string, input: ReceiveTransfer, ctx: StockContext): Promise<StockTransferDto> {
  const companyId = ctx.companyId!;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "StockTransfer" WHERE "id" = ${id}::uuid FOR UPDATE`;
    // Only the receiving branch sees (and can receive) the transfer.
    const transfer = await tx.stockTransfer.findFirst({ where: { id, companyId, toBranchId: ctx.branchId }, include });
    if (!transfer) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found');
    if (transfer.status !== 'SENT') throw new AppError(409, 'TRANSFER_ALREADY_RECEIVED', 'This transfer was already received');

    const received = new Map(input.lines.map((line) => [line.itemId, new Decimal(line.receivedQty)]));
    if (received.size !== input.lines.length) throw new AppError(422, 'DUPLICATE_LINE', 'An item is listed twice', { field: 'lines' });
    const sentIds = new Set(transfer.lines.map((line) => line.itemId));
    const unknown = [...received.keys()].filter((itemId) => !sentIds.has(itemId));
    if (unknown.length) throw new AppError(422, 'TRANSFER_LINE_INVALID', 'Some items are not on this transfer', { itemIds: unknown });
    const missing = transfer.lines.filter((line) => !received.has(line.itemId));
    if (missing.length) throw new AppError(422, 'TRANSFER_LINES_MISSING', 'Enter the received quantity of every item (0 if nothing arrived)', { itemIds: missing.map((line) => line.itemId) });
    for (const line of transfer.lines) {
      const qty = received.get(line.itemId)!;
      if (qty.greaterThan(line.sentQty.toString())) {
        throw new AppError(422, 'RECEIVED_EXCEEDS_SENT', `${line.item.name}: ${qty.toFixed(3)} is more than the ${line.sentQty.toFixed(3)} that was sent`, { itemId: line.itemId, sentQty: line.sentQty.toFixed(3) });
      }
    }

    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.warehouseId);
    const sender = await tx.branch.findUniqueOrThrow({ where: { id: transfer.fromBranchId }, select: { bhfId: true } });
    const company = await tx.company.findUniqueOrThrow({ where: { id: companyId }, select: { tin: true, tradeName: true } });
    const arrived = transfer.lines.filter((line) => received.get(line.itemId)!.greaterThan(0));
    // Goods that never arrived book nothing: the movement carries only what was received, at the sender's unit cost.
    const posted =
      arrived.length > 0
        ? await ledger.post(tx, {
            branchId: ctx.branchId,
            deviceId,
            warehouseId: warehouse.id,
            sarTyCd: '04',
            registrationType: 'M',
            occurredAt: new Date(),
            sourceType: 'TRANSFER',
            sourceId: transfer.id,
            custTin: company.tin,
            custNm: company.tradeName.slice(0, 60),
            custBhfId: sender.bhfId,
            remark: `TRANSFER ${transfer.id}`,
            userId: ctx.userId,
            lines: arrived.map((line) => ({ itemId: line.itemId, qty: received.get(line.itemId)!.toFixed(3), unitPrice: line.unitCost.toString(), unitCost: line.unitCost.toString() })),
          })
        : null;
    for (const line of transfer.lines) {
      await tx.stockTransferLine.update({ where: { id: line.id }, data: { receivedQty: d3(received.get(line.itemId)!) } });
    }
    const short = transfer.lines.some((line) => received.get(line.itemId)!.lessThan(line.sentQty.toString()));
    const status: TransferStatus = short ? 'DISCREPANCY' : 'RECEIVED';
    await tx.stockTransfer.update({
      where: { id },
      data: { status, toWarehouseId: warehouse.id, inMovementId: posted?.movement.id ?? null, receivedById: ctx.userId, receivedAt: new Date() },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'StockTransfer',
      entityId: id,
      before: { status: 'SENT' },
      after: {
        status,
        lines: transfer.lines.map((line) => ({ itemId: line.itemId, sentQty: line.sentQty.toFixed(3), receivedQty: d3(received.get(line.itemId)!) })),
      },
      ip: ctx.ip,
    });
  });
  return getTransfer(id, ctx);
}

export async function getTransfer(id: string, ctx: StockContext): Promise<StockTransferDto> {
  const row = await prisma.stockTransfer.findFirst({
    where: { id, companyId: ctx.companyId!, OR: [{ fromBranchId: ctx.branchId }, { toBranchId: ctx.branchId }] },
    include,
  });
  if (!row) throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer not found');
  return (await toDtos([row]))[0]!;
}

export async function listTransfers(query: ListTransfersQuery, ctx: StockContext): Promise<StockTransferListDto> {
  const direction =
    query.direction === 'in' ? [{ toBranchId: ctx.branchId }] : query.direction === 'out' ? [{ fromBranchId: ctx.branchId }] : [{ fromBranchId: ctx.branchId }, { toBranchId: ctx.branchId }];
  const where: Prisma.StockTransferWhereInput = { companyId: ctx.companyId!, OR: direction, ...(query.status ? { status: query.status } : {}) };
  const [rows, total] = await Promise.all([
    prisma.stockTransfer.findMany({ where, include, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.stockTransfer.count({ where }),
  ]);
  return { data: await toDtos(rows), page: query.page, pageSize: query.pageSize, total };
}

/* ---------- RRA side: what RRA lists for the receiving branch ---------- */

const stockRowSchema = z.object({
  custTin: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  custBhfId: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  sarNo: z.coerce.number().int(),
});

/**
 * Asks RRA (/stock/selectStockItems) which movements other branches sent to this branch and marks the matching
 * transfers "seen on RRA". Rows of other TINs or without a local transfer are ignored. Same-company transfers can
 * be received without waiting for this: it only informs the screen.
 */
export async function syncTransfersSeen(
  db: PrismaClient,
  vsdc: VsdcCaller,
  options: { companyId: string; branchId: string; userId?: string; ip?: string; now?: () => Date },
): Promise<TransferSyncDto> {
  const now = options.now ?? (() => new Date());
  const key = syncKey(options.branchId);
  const lastReqDt = (await db.syncState.findUnique({ where: { kind: key } }))?.lastReqDt ?? INITIAL_LAST_REQ_DT;
  const startedAt = toVsdcDateTime(now());
  const response = await vsdc.call<{ stockList?: unknown[] }>(SELECT_STOCK_ITEMS_PATH, { lastReqDt });
  const info = describeVsdcResult(response.resultCd, response.resultMsg);
  const success = isVsdcSuccess(response.resultCd);
  const rows = response.resultCd === '000' ? (response.data?.stockList ?? []) : [];
  const newReqDt = success ? startedAt : lastReqDt;
  const company = await db.company.findUniqueOrThrow({ where: { id: options.companyId }, select: { tin: true } });

  return db.$transaction(async (tx) => {
    let seen = 0;
    for (const raw of rows) {
      const parsed = stockRowSchema.safeParse(raw);
      if (!parsed.success || parsed.data.custTin !== company.tin) continue;
      const sender = await tx.branch.findFirst({ where: { companyId: options.companyId, bhfId: parsed.data.custBhfId }, select: { id: true } });
      if (!sender) continue;
      const movement = await tx.stockMovement.findFirst({ where: { branchId: sender.id, sarNo: parsed.data.sarNo, sarTyCd: '13', sourceType: 'TRANSFER' }, select: { id: true } });
      if (!movement) continue;
      const updated = await tx.stockTransfer.updateMany({
        where: { outMovementId: movement.id, toBranchId: options.branchId, seenOnRraAt: null },
        data: { seenOnRraAt: now() },
      });
      seen += updated.count;
    }
    await tx.syncState.upsert({
      where: { kind: key },
      create: { kind: key, lastReqDt: newReqDt, lastSyncAt: success ? now() : null, lastResultCd: info.code, lastResultMsg: response.resultMsg || null },
      update: { ...(success ? { lastReqDt: newReqDt, lastSyncAt: now() } : {}), lastResultCd: info.code, lastResultMsg: response.resultMsg || null },
    });
    if (seen > 0 || options.userId) {
      await auditService.record(tx, {
        userId: options.userId,
        action: 'UPDATE',
        entity: 'SyncState',
        entityId: key,
        before: { lastReqDt },
        after: { lastReqDt: newReqDt, resultCd: info.code, seen },
        ip: options.ip,
      });
    }
    return { resultCd: info.code, message: info.message, seen, lastReqDt: newReqDt };
  });
}
