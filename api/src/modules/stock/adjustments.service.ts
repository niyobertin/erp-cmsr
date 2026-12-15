/**
 * Stock adjustments, discarding (CMSR-44) and processing from the bill of materials. Each one is posted
 * through StockLedgerService (sourceType ADJUSTMENT / PROCESSING, registrationType M), so it reaches RRA
 * as saveStockItems + saveStockMaster; outgoing quantities can never make stock negative.
 */
import { accountingHook } from '../accounting/accounting.hooks.js';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  addDaysIso,
  kigaliDayStart,
  PROCESSING_IN_SAR_TYPE,
  PROCESSING_OUT_SAR_TYPE,
  quantity,
  stockDirection,
  type AdjustmentSarType,
  type CreateStockAdjustment,
  type CreateStockProcessing,
  type ListStockAdjustmentsQuery,
  type StockAdjustmentDto,
  type StockAdjustmentListDto,
  type StockProcessingResultDto,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany } from '../../lib/tenant.js';
import { getBom } from '../items/bom.service.js';
import { movementDetail, type StockContext } from './stock.service.js';
import * as ledger from './stockLedger.service.js';
import { resolveWarehouse } from './warehouses.service.js';

type Tx = Prisma.TransactionClient;

const adjustmentInclude = {
  movement: {
    select: {
      sarNo: true,
      totAmt: true,
      syncStatus: true,
      warehouse: { select: { name: true } },
      lines: { orderBy: { itemSeq: 'asc' }, select: { itemId: true, qty: true, balanceAfter: true, item: { select: { itemCd: true, name: true } } } },
    },
  },
} satisfies Prisma.StockAdjustmentInclude;

type AdjustmentRow = Prisma.StockAdjustmentGetPayload<{ include: typeof adjustmentInclude }>;

function toAdjustmentDto(row: AdjustmentRow, users: Map<string, string | null>): StockAdjustmentDto {
  return {
    id: row.id,
    sarTyCd: row.sarTyCd as AdjustmentSarType,
    reason: row.reason,
    warehouseId: row.warehouseId,
    warehouseName: row.movement.warehouse.name,
    movementId: row.movementId,
    sarNo: row.movement.sarNo,
    totAmt: row.movement.totAmt.toFixed(2),
    syncStatus: row.movement.syncStatus,
    createdById: row.createdById,
    createdByName: users.get(row.createdById) ?? null,
    createdAt: row.createdAt.toISOString(),
    lines: row.movement.lines.map((line) => ({
      itemId: line.itemId,
      itemCd: line.item.itemCd,
      name: line.item.name,
      qty: line.qty.toFixed(3),
      balanceAfter: line.balanceAfter.toFixed(3),
    })),
  };
}

async function userNames(db: Tx, ids: string[]): Promise<Map<string, string | null>> {
  const users = await db.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true, username: true } });
  return new Map(users.map((user) => [user.id, user.fullName || user.username]));
}

/** Cost per unit for a stock line: the warehouse's average cost, or the item's cost price until step 45 fills avgCost. */
async function unitCosts(tx: Tx, warehouseId: string, items: { id: string; costPrice: Prisma.Decimal }[]): Promise<Map<string, Prisma.Decimal>> {
  const balances = await tx.stockBalance.findMany({ where: { warehouseId, itemId: { in: items.map((item) => item.id) } }, select: { itemId: true, avgCost: true } });
  const avg = new Map(balances.map((row) => [row.itemId, row.avgCost]));
  return new Map(items.map((item) => {
    const average = avg.get(item.id);
    return [item.id, average && average.greaterThan(0) ? average : item.costPrice];
  }));
}

/** POST /stock/adjustments (stock.adjust, audited). */
export async function createAdjustment(input: CreateStockAdjustment, ctx: StockContext): Promise<StockAdjustmentDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.warehouseId);
    const items = await tx.item.findMany({ where: { id: { in: input.lines.map((line) => line.itemId) }, companyId } });
    const byId = new Map(items.map((item) => [item.id, item]));
    input.lines.forEach((line, index) => {
      const item = byId.get(line.itemId);
      if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { field: `lines.${index}.itemId` });
      if (item.itemTyCd === 'SERVICE') {
        throw new AppError(422, 'SERVICE_HAS_NO_STOCK', `${item.name} is a service and holds no stock`, { field: `lines.${index}.itemId` });
      }
      if (item.trackExpiry && stockDirection(input.sarTyCd) === 'IN' && !line.expiryDate) {
        throw new AppError(422, 'EXPIRY_REQUIRED', `${item.name} is tracked by expiry: enter the expiry date`, { field: `lines.${index}.expiryDate` });
      }
    });
    const costs = await unitCosts(tx, warehouse.id, items);
    const adjustmentId = randomUUID();
    const posted = await ledger.post(tx, {
      branchId: ctx.branchId,
      deviceId,
      warehouseId: warehouse.id,
      sarTyCd: input.sarTyCd,
      registrationType: 'M',
      occurredAt: new Date(),
      sourceType: 'ADJUSTMENT',
      sourceId: adjustmentId,
      remark: input.reason,
      allowNegative: false,
      userId: ctx.userId,
      lines: input.lines.map((line) => ({
        itemId: line.itemId,
        qty: line.qty,
        unitPrice: costs.get(line.itemId)!.toString(),
        batchId: line.batchNo ?? null,
        expiryDate: line.expiryDate ? new Date(`${line.expiryDate}T00:00:00Z`) : null,
      })),
    });
    if (!posted) throw new AppError(422, 'SERVICE_HAS_NO_STOCK', 'Services hold no stock');
    await accountingHook.postStockMovement(tx, posted.movement.id);

    const row = await tx.stockAdjustment.create({
      data: {
        id: adjustmentId,
        companyId,
        branchId: ctx.branchId,
        warehouseId: warehouse.id,
        sarTyCd: input.sarTyCd,
        reason: input.reason,
        movementId: posted.movement.id,
        createdById: ctx.userId,
      },
      include: adjustmentInclude,
    });
    const dto = toAdjustmentDto(row, await userNames(tx, [ctx.userId]));
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'StockAdjustment',
      entityId: row.id,
      after: { sarTyCd: dto.sarTyCd, sarNo: dto.sarNo, warehouse: dto.warehouseName, lines: dto.lines.map(({ itemCd, qty, balanceAfter }) => ({ itemCd, qty, balanceAfter })) },
      reason: input.reason,
      ip: ctx.ip,
    });
    return dto;
  });
}

/** GET /stock/adjustments?from=&to=&type= — the branch's adjustments, newest first. */
export async function listAdjustments(query: ListStockAdjustmentsQuery, ctx: StockContext): Promise<StockAdjustmentListDto> {
  const where: Prisma.StockAdjustmentWhereInput = {
    companyId: companyFilter(ctx),
    branchId: ctx.branchId,
    ...(query.type ? { sarTyCd: query.type } : {}),
    ...(query.from || query.to
      ? {
          createdAt: {
            ...(query.from ? { gte: kigaliDayStart(query.from) } : {}),
            ...(query.to ? { lt: kigaliDayStart(addDaysIso(query.to, 1)) } : {}),
          },
        }
      : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.stockAdjustment.count({ where }),
    prisma.stockAdjustment.findMany({
      where,
      include: adjustmentInclude,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  const users = await userNames(prisma, rows.map((row) => row.createdById));
  return { data: rows.map((row) => toAdjustmentDto(row, users)), page: query.page, pageSize: query.pageSize, total };
}

/**
 * POST /stock/processing (stock.adjust, audited): produce `qty` of a finished item from its BOM in one
 * transaction — OUT 14 for every component (component qty × qty, at its cost) and IN 05 for the parent at
 * the BOM unit cost. Any short component rejects the whole run (422 INSUFFICIENT_STOCK listing them all).
 */
export async function createProcessing(input: CreateStockProcessing, ctx: StockContext): Promise<StockProcessingResultDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    const parent = await tx.item.findFirst({ where: { id: input.parentItemId, companyId } });
    if (!parent) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { field: 'parentItemId' });
    if (parent.itemTyCd === 'SERVICE') throw new AppError(422, 'SERVICE_HAS_NO_STOCK', `${parent.name} is a service and cannot be produced`, { field: 'parentItemId' });
    if (!parent.active) throw new AppError(422, 'ITEM_INACTIVE', `${parent.name} is deactivated`, { field: 'parentItemId' });
    const bom = await getBom(tx, parent);
    if (bom.components.length === 0) {
      throw new AppError(422, 'BOM_EMPTY', `${parent.name} has no bill of materials: add its components first`, { field: 'parentItemId' });
    }
    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.warehouseId);
    const runs = quantity(input.qty);
    const processingId = randomUUID();
    const remark = input.reason ?? `Processing ${runs.toFixed(3)} × ${parent.itemCd}`;
    const common = {
      branchId: ctx.branchId,
      deviceId,
      warehouseId: warehouse.id,
      registrationType: 'M' as const,
      occurredAt: new Date(),
      sourceType: 'PROCESSING' as const,
      sourceId: processingId,
      remark,
      allowNegative: false,
      userId: ctx.userId,
    };
    const componentLines = bom.components.map((component) => ({
      itemId: component.componentItemId,
      qty: quantity(new Prisma.Decimal(component.qty).times(runs).toString()),
      unitPrice: component.costPrice,
    }));
    const consumed = await ledger.post(tx, {
      ...common,
      sarTyCd: PROCESSING_OUT_SAR_TYPE,
      lines: componentLines,
    });
    // The produced item enters at what its components cost from stock (weighted averages, CMSR-48).
    const consumedValue = componentLines.reduce((sum, line, index) => {
      const cost = consumed?.lineCosts[index];
      return cost ? sum.plus(cost.times(line.qty)) : sum;
    }, new Prisma.Decimal(0));
    const producedUnitCost = consumedValue.greaterThan(0) ? consumedValue.dividedBy(runs) : new Prisma.Decimal(bom.unitCost);
    const produced = await ledger.post(tx, {
      ...common,
      sarTyCd: PROCESSING_IN_SAR_TYPE,
      lines: [{ itemId: parent.id, qty: runs, unitPrice: bom.unitCost, unitCost: producedUnitCost.toString() }],
    });
    if (!consumed || !produced) throw new Error('Processing posted no stock movement');

    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'StockProcessing',
      entityId: processingId,
      after: {
        itemCd: parent.itemCd,
        qty: runs.toFixed(3),
        unitCost: bom.unitCost,
        consumedSarNo: consumed.movement.sarNo,
        producedSarNo: produced.movement.sarNo,
        components: bom.components.map(({ itemCd, qty }) => ({ itemCd, qtyPerUnit: qty })),
      },
      reason: input.reason,
      ip: ctx.ip,
    });
    return {
      processingId,
      unitCost: bom.unitCost,
      consumed: await movementDetail(tx, consumed.movement.id, ctx),
      produced: await movementDetail(tx, produced.movement.id, ctx),
    };
  });
}
