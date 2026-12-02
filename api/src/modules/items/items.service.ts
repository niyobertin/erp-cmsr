import { Prisma, type Item } from '@prisma/client';
import {
  CODE_CLASSES,
  ITEM_LOCKED_FIELDS,
  PRICE_LEVELS,
  type CreateItem,
  type ItemDto,
  type ItemLookupDto,
  type ItemLookupQuery,
  type PriceGroup,
  appliedPriceGroup,
  resolvePrice,
  type ItemResyncResultDto,
  type ItemListDto,
  type ItemStockDto,
  type ItemTaxType,
  type ListItemsQuery,
  type UpdateItem,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';
import * as categories from '../categories/categories.service.js';
import * as stock from '../stock/stock.service.js';
import * as codes from '../rra/codes.service.js';
import * as itemClasses from '../rra/itemClasses.service.js';
import * as itemCode from './itemCode.service.js';
import { ITEM_SOURCE_TYPE, enqueueItemSave, itemSyncDeviceId } from './items.sync.js';

type Tx = Prisma.TransactionClient;
export type ServiceContext = TenantContext;

const decimal = (value: Prisma.Decimal | null): string | null =>
  value === null ? null : value.toFixed(2);

export function toDto(item: Item): ItemDto {
  return {
    id: item.id,
    itemCd: item.itemCd,
    itemClsCd: item.itemClsCd,
    itemTyCd: item.itemTyCd,
    name: item.name,
    standardName: item.standardName,
    categoryId: item.categoryId,
    originCountry: item.originCountry,
    pkgUnitCd: item.pkgUnitCd,
    qtyUnitCd: item.qtyUnitCd,
    taxTyCd: item.taxTyCd as ItemTaxType,
    barcode: item.barcode,
    batchNo: item.batchNo,
    defaultPrice: item.defaultPrice.toFixed(2),
    priceL1: decimal(item.priceL1),
    priceL2: decimal(item.priceL2),
    priceL3: decimal(item.priceL3),
    priceL4: decimal(item.priceL4),
    priceL5: decimal(item.priceL5),
    costPrice: item.costPrice.toFixed(2),
    safetyQty: decimal(item.safetyQty),
    trackExpiry: item.trackExpiry,
    insuranceApplicable: item.insuranceApplicable,
    active: item.active,
    syncStatus: item.syncStatus,
    syncError: item.syncError,
    locked: isSentToRra(item),
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

/** Audit snapshot: the RRA attributes and prices as strings. */
function snapshot(item: Item): Partial<ItemDto> {
  const dto: Partial<ItemDto> = toDto(item);
  delete dto.id;
  delete dto.locked;
  delete dto.createdAt;
  delete dto.updatedAt;
  delete dto.syncError;
  return dto;
}

/** RRA has accepted the item at least once (markItemSent sets syncStatus SENT and firstSentAt). */
const isSentToRra = (item: Pick<Item, 'syncStatus' | 'firstSentAt'>) =>
  item.syncStatus === 'SENT' || item.firstSentAt !== null;

/**
 * Whether any document references the item. No document table has item lines yet: stock movements
 * (step 21), sales lines (step 33) and purchase lines (step 47) add their checks here.
 */
async function isUsedInDocuments(_tx: Tx, _itemId: string): Promise<boolean> {
  return false;
}

/**
 * Server-side RRA checks (the zod schema checks only the shape): the item class must be an active RRA
 * item class (step 14) and origin, packaging unit, quantity unit and tax type active RRA codes (step 13).
 */
async function assertRraAttributes(input: CreateItem): Promise<void> {
  await itemClasses.validate(input.itemClsCd);
  await codes.assertValid(CODE_CLASSES.COUNTRY, input.originCountry, 'originCountry');
  await codes.assertValid(CODE_CLASSES.PACKAGING_UNIT, input.pkgUnitCd, 'pkgUnitCd');
  await codes.assertValid(CODE_CLASSES.QUANTITY_UNIT, input.qtyUnitCd, 'qtyUnitCd');
  await codes.assertValid(CODE_CLASSES.TAX_TYPE, input.taxTyCd, 'taxTyCd');
}

/** Editable columns from a validated create/update body (never itemCd, companyId or sync fields). */
function itemData(input: CreateItem) {
  const prices = Object.fromEntries(
    PRICE_LEVELS.map((field) => [field, input[field] ?? null]),
  ) as Record<(typeof PRICE_LEVELS)[number], string | null>;
  return {
    itemClsCd: input.itemClsCd,
    itemTyCd: input.itemTyCd,
    name: input.name,
    standardName: input.standardName ?? null,
    categoryId: input.categoryId ?? null,
    originCountry: input.originCountry,
    pkgUnitCd: input.pkgUnitCd,
    qtyUnitCd: input.qtyUnitCd,
    taxTyCd: input.taxTyCd,
    barcode: input.barcode ?? null,
    batchNo: input.batchNo ?? null,
    defaultPrice: input.defaultPrice,
    ...prices,
    safetyQty: input.safetyQty ?? null,
    trackExpiry: input.trackExpiry,
    insuranceApplicable: input.insuranceApplicable,
  };
}

/** Items of another company answer 404, like items that do not exist. */
async function loadItem(db: Tx, id: string, ctx: ServiceContext, lock = false): Promise<Item> {
  if (lock) {
    // Serialises concurrent edits of one item so the lock check and the update see the same row.
    await db.$queryRaw`SELECT 1 FROM "Item" WHERE "id" = ${id}::uuid AND "companyId" = ${companyFilter(ctx)}::uuid FOR UPDATE`;
  }
  const item = await db.item.findFirst({ where: { id, companyId: companyFilter(ctx) } });
  if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found');
  return item;
}

function uniqueViolation(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    const target = JSON.stringify(error.meta?.target ?? '');
    if (target.includes('barcode'))
      return new AppError(409, 'BARCODE_TAKEN', 'Another item already uses this barcode', {
        field: 'barcode',
      });
  }
  return error;
}

export async function listItems(query: ListItemsQuery, ctx: ServiceContext): Promise<ItemListDto> {
  const text = query.q;
  const where: Prisma.ItemWhereInput = {
    companyId: companyFilter(ctx),
    ...(text
      ? {
          OR: (['name', 'itemCd', 'barcode'] as const).map((field) => ({
            [field]: { contains: text, mode: 'insensitive' as const },
          })),
        }
      : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.type ? { itemTyCd: query.type } : {}),
    ...(query.active !== undefined ? { active: query.active } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.item.count({ where }),
    prisma.item.findMany({
      where,
      orderBy: [{ active: 'desc' }, { name: 'asc' }, { itemCd: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { data: items.map(toDto), page: query.page, pageSize: query.pageSize, total };
}

export async function getItem(id: string, ctx: ServiceContext): Promise<ItemDto> {
  const item = await prisma.item.findFirst({ where: { id, companyId: companyFilter(ctx) } });
  if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found');
  return toDto(item);
}

export async function createItem(input: CreateItem, ctx: ServiceContext): Promise<ItemDto> {
  const companyId = requireCompany(ctx);
  await assertRraAttributes(input);
  try {
    return await prisma.$transaction(async (tx) => {
      await categories.assertUsable(tx, input.categoryId, companyId);
      const itemCd = await itemCode.generate(tx, companyId, input);
      const item = await tx.item.create({
        data: { companyId, itemCd, ...itemData(input), costPrice: input.costPrice ?? '0' },
      });
      await enqueueItemSave(tx, item, ctx.userId);
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'Item',
        entityId: item.id,
        after: snapshot(item),
        ip: ctx.ip,
      });
      return toDto(item);
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
}

/**
 * Full update. itemCd is never written. Once the item was sent to RRA or used in a document, the
 * fields that make up the itemCd (ITEM_LOCKED_FIELDS) keep their values (409 ITEM_LOCKED). Any change
 * is queued for RRA (/items/saveItems) in the same transaction and sets syncStatus back to PENDING.
 */
export async function updateItem(
  id: string,
  input: UpdateItem,
  ctx: ServiceContext,
): Promise<ItemDto> {
  requireCompany(ctx);
  await assertRraAttributes(input);
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await loadItem(tx, id, ctx, true);
      await categories.assertUsable(tx, input.categoryId, before.companyId, before.categoryId);
      if (input.itemCd !== undefined && input.itemCd !== before.itemCd) {
        throw new AppError(
          409,
          'ITEM_CODE_READ_ONLY',
          'The item code is generated once and never changes',
          { field: 'itemCd' },
        );
      }
      const changedLocked = ITEM_LOCKED_FIELDS.filter((field) => before[field] !== input[field]);
      if (changedLocked.length > 0 && (isSentToRra(before) || (await isUsedInDocuments(tx, id)))) {
        throw new AppError(
          409,
          'ITEM_LOCKED',
          'Product type, origin, packaging unit and quantity unit cannot change after the item was sent to RRA or used in a document',
          { fields: changedLocked },
        );
      }
      const data = {
        ...itemData(input),
        ...(input.costPrice !== undefined && input.costPrice !== null
          ? { costPrice: input.costPrice }
          : {}),
      };
      const after = await tx.item.update({
        where: { id },
        data: { ...data, ...resend(before) },
      });
      await enqueueItemSave(tx, after, ctx.userId);
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Item',
        entityId: id,
        before: snapshot(before),
        after: snapshot(after),
        ip: ctx.ip,
      });
      return toDto(after);
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
}

/** PATCH /items/:id/active: deactivate (useYn N) or reactivate. Items are never deleted. */
export async function setItemActive(
  id: string,
  active: boolean,
  ctx: ServiceContext,
): Promise<ItemDto> {
  requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    const before = await loadItem(tx, id, ctx, true);
    if (before.active === active) return toDto(before);
    const after = await tx.item.update({
      where: { id },
      data: { active, ...resend(before) },
    });
    await enqueueItemSave(tx, after, ctx.userId);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Item',
      entityId: id,
      before: { active: before.active },
      after: { active: after.active },
      ip: ctx.ip,
    });
    return toDto(after);
  });
}

/**
 * Every change is queued for RRA (enqueueItemSave), so the item is PENDING again and the last error is
 * cleared. firstSentAt keeps the lock in place for an item RRA already holds.
 */
function resend(before: Item): Prisma.ItemUncheckedUpdateInput {
  return {
    syncStatus: 'PENDING',
    syncError: null,
    ...(before.syncStatus === 'SENT' && !before.firstSentAt ? { firstSentAt: new Date() } : {}),
  };
}

/** An item message that the worker has not finished yet (PENDING, or FAILED and backing off). */
async function hasWaitingMessage(tx: Tx, itemId: string): Promise<boolean> {
  const waiting = await tx.outbox.count({
    where: { sourceType: ITEM_SOURCE_TYPE, sourceId: itemId, status: { in: ['PENDING', 'FAILED'] } },
  });
  return waiting > 0;
}

async function requireItemDevice(tx: Tx, companyId: string): Promise<void> {
  if (!(await itemSyncDeviceId(tx, companyId))) {
    throw new AppError(
      423,
      'DEVICE_NOT_INITIALIZED',
      'Initialize a VSDC device first: items are sent to RRA through it',
    );
  }
}

/**
 * POST /items/:id/resync: queues the item's current state for /items/saveItems again (a FAILED item, an
 * item created before the device was initialized, or a manual re-push). 409 ITEM_SYNC_QUEUED while a
 * message of the item is still waiting; 423 DEVICE_NOT_INITIALIZED without a device. Audited.
 */
export async function resyncItem(id: string, ctx: ServiceContext): Promise<ItemDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    const before = await loadItem(tx, id, ctx, true);
    if (await hasWaitingMessage(tx, id)) {
      throw new AppError(409, 'ITEM_SYNC_QUEUED', 'This item is already waiting to be sent to RRA');
    }
    await requireItemDevice(tx, companyId);
    const after = await tx.item.update({ where: { id }, data: resend(before) });
    await enqueueItemSave(tx, after, ctx.userId);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Item',
      entityId: id,
      before: { syncStatus: before.syncStatus, syncError: before.syncError },
      after: { syncStatus: after.syncStatus },
      reason: 'Resend to RRA',
      ip: ctx.ip,
    });
    return toDto(after);
  });
}

/** POST /items/resync-failed: resync of every FAILED item of the company that has no waiting message. */
export async function resyncFailedItems(ctx: ServiceContext): Promise<ItemResyncResultDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(
    async (tx) => {
      await requireItemDevice(tx, companyId);
      const failed = await tx.item.findMany({
        where: { companyId, syncStatus: 'FAILED' },
        orderBy: { itemCd: 'asc' },
      });
      let queued = 0;
      let skipped = 0;
      for (const item of failed) {
        if (await hasWaitingMessage(tx, item.id)) {
          skipped += 1;
          continue;
        }
        const after = await tx.item.update({ where: { id: item.id }, data: resend(item) });
        await enqueueItemSave(tx, after, ctx.userId);
        queued += 1;
      }
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Item',
        entityId: companyId,
        after: { queued, skipped, itemCds: failed.map((item) => item.itemCd) },
        reason: 'Resend failed items to RRA',
        ip: ctx.ip,
      });
      return { queued, skipped };
    },
    { timeout: 60_000 },
  );
}

/**
 * GET /items/lookup?barcode= (CMSR-36): the POS scan. One index probe on the unique
 * (companyId, barcode) index. Unknown barcode → 404 ITEM_NOT_FOUND; inactive item → 422 ITEM_INACTIVE
 * (useYn N items cannot be sold). The price is resolvePrice(item, group), where group is the
 * customer's priceGroup when customerId is given (CMSR-38), else the explicit priceGroup.
 */
export async function lookupByBarcode(
  query: ItemLookupQuery,
  ctx: ServiceContext & { branchId: string },
): Promise<ItemLookupDto> {
  const item = await prisma.item.findUnique({
    where: { companyId_barcode: { companyId: companyFilter(ctx), barcode: query.barcode } },
  });
  if (!item) {
    throw new AppError(404, 'ITEM_NOT_FOUND', `No item has the barcode ${query.barcode}`, {
      field: 'barcode',
    });
  }
  if (!item.active) {
    throw new AppError(422, 'ITEM_INACTIVE', `${item.name} is deactivated and cannot be sold`, {
      field: 'barcode',
    });
  }
  // The sale's customer decides the price group (CMSR-38); without one, the explicit priceGroup.
  const customer = query.customerId
    ? await prisma.customer.findFirst({ where: { id: query.customerId, companyId: companyFilter(ctx) }, select: { priceGroup: true } })
    : null;
  if (query.customerId && !customer) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found', { field: 'customerId' });
  }
  const group = (customer ? customer.priceGroup : (query.priceGroup ?? null)) as PriceGroup | null;
  return {
    item: toDto(item),
    price: resolvePrice(item, group).toFixed(2),
    priceGroup: appliedPriceGroup(item, group),
    // Services hold no stock (no ledger rows): null rather than a misleading 0.
    availableQty: item.itemTyCd === 'SERVICE' ? null : await stock.availableQty(prisma, item.id, ctx.branchId),
  };
}

/** GET /items/:id/stock: the item's stock (CMSR-43 ledger balances) in each branch the user is assigned to. */
export async function getItemStock(id: string, ctx: ServiceContext & { branchIds: string[] }): Promise<ItemStockDto[]> {
  const item = await getItem(id, ctx);
  if (item.itemTyCd === 'SERVICE') return [];
  return stock.itemStockByBranch(id, companyFilter(ctx), ctx.branchIds);
}
