/**
 * Mapping, approval and cancellation of import declarations (CMSR-67, RRA #68 #74, test T24).
 *
 *  - map: item + total landed cost (RWF) + warehouse (+ unit conversion when the declared unit differs from the item's).
 *  - approve (one transaction): status 3, outbox /imports/updateImportItems FIRST, then the stock movement 01 (Incoming
 *    - Import) at unit cost = landed cost / our quantity, which moves the weighted average and queues saveStockItems +
 *    saveStockMaster behind the update row.
 *  - cancel: status 4 and the same update message with 4; no stock moves.
 * Only declarations still unsent / waiting (1 or 2) can be decided; a decision is final here.
 */
import { Prisma } from '@prisma/client';
import { Decimal, type ApproveImportInput, type CancelImportInput, type ImportItemDto, type MapImportInput } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import { prisma } from '../../lib/prisma.js';
import { accountingHook } from '../sales/sales.service.js';
import * as ledger from '../stock/stockLedger.service.js';
import { resolveWarehouse } from '../stock/warehouses.service.js';
import { IMPORT_SOURCE_TYPE, UPDATE_IMPORT_ITEMS_PATH } from './imports.onSent.js';
import { toDto } from './imports.service.js';

type Tx = Prisma.TransactionClient;
type Row = Prisma.ImportItemGetPayload<object>;
export type DecisionContext = { userId: string; companyId: string; branchId: string; ip?: string };

const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

async function lockOpen(tx: Tx, id: string, ctx: DecisionContext): Promise<Row> {
  await tx.$queryRaw`SELECT "id" FROM "ImportItem" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const row = await tx.importItem.findFirst({ where: { id, companyId: ctx.companyId, branchId: ctx.branchId } });
  if (!row) throw new AppError(404, 'IMPORT_NOT_FOUND', 'Import declaration not found');
  if (row.statusCd !== '1' && row.statusCd !== '2') {
    throw new AppError(409, 'IMPORT_ALREADY_DECIDED', `This declaration is already ${row.statusCd === '3' ? 'approved' : 'cancelled'}.`);
  }
  return row;
}

const snapshot = (row: Row) => ({
  statusCd: row.statusCd,
  mappedItemId: row.mappedItemId,
  landedCost: row.landedCost?.toFixed(2) ?? null,
  warehouseId: row.warehouseId,
  unitConversion: row.unitConversion?.toString() ?? null,
});

export async function mapImport(id: string, input: MapImportInput, ctx: DecisionContext): Promise<ImportItemDto> {
  const updated = await prisma.$transaction(async (tx) => {
    const row = await lockOpen(tx, id, ctx);
    const item = await tx.item.findFirst({ where: { id: input.itemId, companyId: ctx.companyId } });
    if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { field: 'itemId' });
    if (!item.active) throw new AppError(422, 'ITEM_INACTIVE', `${item.name} is deactivated`, { field: 'itemId' });
    if (item.itemTyCd === 'SERVICE') throw new AppError(422, 'ITEM_NOT_STOCKED', 'A service holds no stock, so it cannot receive an import', { field: 'itemId' });
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.warehouseId);

    // Declared in kilograms, kept in bags? Then someone has to say how many of ours make one of theirs.
    const unitsDiffer = Boolean(row.qtyUnitCd) && row.qtyUnitCd !== item.qtyUnitCd;
    if (unitsDiffer && input.conversionFactor === undefined) {
      throw new AppError(422, 'UNIT_CONVERSION_REQUIRED', `The declaration is in ${row.qtyUnitCd} but ${item.name} is kept in ${item.qtyUnitCd}. Enter how many ${item.qtyUnitCd} one ${row.qtyUnitCd} makes.`, {
        field: 'conversionFactor',
        declaredUnit: row.qtyUnitCd,
        itemUnit: item.qtyUnitCd,
      });
    }
    const factor = unitsDiffer ? new Decimal(input.conversionFactor!) : new Decimal(1);
    const saved = await tx.importItem.update({
      where: { id },
      data: { mappedItemId: item.id, landedCost: d2(input.landedCost), warehouseId: warehouse.id, unitConversion: factor.toDecimalPlaces(6).toString() },
    });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'ImportItem', entityId: id, before: snapshot(row), after: snapshot(saved), ip: ctx.ip });
    return saved;
  });
  return toDto(updated);
}

async function reportStatus(tx: Tx, row: Row, status: '3' | '4', remark: string, ctx: DecisionContext, item: { itemCd: string; itemClsCd: string } | null) {
  const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { username: true, fullName: true } });
  const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
  const id = await enqueue(tx, {
    deviceId,
    endpoint: UPDATE_IMPORT_ITEMS_PATH,
    sourceType: IMPORT_SOURCE_TYPE,
    sourceId: row.id,
    payload: {
      taskCd: row.taskCd,
      dclDe: row.dclDe,
      itemSeq: row.itemSeq,
      hsCd: row.hsCd,
      ...(item ? { itemClsCd: item.itemClsCd, itemCd: item.itemCd } : {}),
      imptItemSttsCd: status,
      remark,
      modrNm: user.fullName || user.username,
      modrId: user.username,
    } as unknown as Prisma.InputJsonValue,
  });
  return { outboxId: id, deviceId };
}

export async function approveImport(id: string, input: ApproveImportInput, ctx: DecisionContext): Promise<ImportItemDto> {
  const updated = await prisma.$transaction(async (tx) => {
    const row = await lockOpen(tx, id, ctx);
    if (!row.mappedItemId || row.landedCost === null || !row.warehouseId) {
      throw new AppError(422, 'IMPORT_NOT_MAPPED', 'Map this declaration to an item (with its landed cost) before approving it');
    }
    const item = await tx.item.findFirstOrThrow({ where: { id: row.mappedItemId, companyId: ctx.companyId } });
    const ourQty = new Decimal(row.qty.toString()).times(row.unitConversion?.toString() ?? 1);
    if (ourQty.lessThanOrEqualTo(0)) throw new AppError(422, 'IMPORT_QTY_INVALID', 'The declared quantity must be greater than 0');
    const unitCost = new Decimal(row.landedCost.toString()).dividedBy(ourQty);

    const saved = await tx.importItem.update({ where: { id }, data: { statusCd: '3', remark: input.remark ?? 'approved', syncStatus: 'PENDING', syncError: null } });
    // RRA hears about the approval first, then about the stock it caused (the outbox sends a device's rows in order).
    const { outboxId, deviceId } = await reportStatus(tx, row, '3', input.remark ?? 'approved', ctx, { itemCd: item.itemCd, itemClsCd: item.itemClsCd });
    const posted = await ledger.post(tx, {
      branchId: ctx.branchId,
      deviceId,
      warehouseId: row.warehouseId,
      sarTyCd: '01',
      registrationType: 'A',
      occurredAt: new Date(),
      sourceType: 'IMPORT',
      sourceId: row.id,
      custNm: row.supplierName?.slice(0, 60) ?? null,
      remark: `Import ${row.dclNo}`,
      userId: ctx.userId,
      lines: [{ itemId: item.id, qty: ourQty.toFixed(3), unitPrice: unitCost.toFixed(4) }],
    });
    if (posted) await tx.outbox.update({ where: { id: posted.stockIoOutboxId }, data: { dependsOn: outboxId } });
    await accountingHook.postImport(tx, row.id);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'ImportItem',
      entityId: id,
      before: snapshot(row),
      after: { ...snapshot(saved), qty: ourQty.toFixed(3), unitCost: unitCost.toFixed(4) },
      ip: ctx.ip,
    });
    return saved;
  });
  return toDto(updated);
}

export async function cancelImport(id: string, input: CancelImportInput, ctx: DecisionContext): Promise<ImportItemDto> {
  const updated = await prisma.$transaction(async (tx) => {
    const row = await lockOpen(tx, id, ctx);
    const item = row.mappedItemId ? await tx.item.findFirst({ where: { id: row.mappedItemId, companyId: ctx.companyId }, select: { itemCd: true, itemClsCd: true } }) : null;
    const saved = await tx.importItem.update({ where: { id }, data: { statusCd: '4', remark: input.remark, syncStatus: 'PENDING', syncError: null } });
    await reportStatus(tx, row, '4', input.remark, ctx, item);
    await auditService.record(tx, { userId: ctx.userId, action: 'CANCEL', entity: 'ImportItem', entityId: id, before: snapshot(row), after: snapshot(saved), reason: input.remark, ip: ctx.ip });
    return saved;
  });
  return toDto(updated);
}
