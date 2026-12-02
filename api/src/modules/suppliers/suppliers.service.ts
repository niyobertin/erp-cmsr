import { Prisma, type Supplier } from '@prisma/client';
import type { CreateSupplier, ListSuppliersQuery, SupplierDto, SupplierItemMapDto, SupplierListDto, UpdateSupplier, UpsertSupplierItemMap } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';
import * as itemMaps from './itemMap.service.js';

type Tx = Prisma.TransactionClient;

export function toDto(supplier: Supplier & { _count?: { itemMaps: number } }): SupplierDto {
  return {
    id: supplier.id,
    tin: supplier.tin,
    name: supplier.name,
    phone: supplier.phone,
    email: supplier.email,
    address: supplier.address,
    paymentTermDays: supplier.paymentTermDays,
    active: supplier.active,
    itemMapCount: supplier._count?.itemMaps ?? 0,
    createdAt: supplier.createdAt.toISOString(),
    updatedAt: supplier.updatedAt.toISOString(),
  };
}

const withCount = { _count: { select: { itemMaps: true } } } as const;

function snapshot(supplier: Supplier) {
  const { createdAt: _c, updatedAt: _u, ...rest } = supplier;
  return rest;
}

function supplierData(input: CreateSupplier | UpdateSupplier) {
  return {
    tin: input.tin ?? null,
    name: input.name,
    phone: input.phone ?? null,
    email: input.email ?? null,
    address: input.address ?? null,
    paymentTermDays: input.paymentTermDays,
  };
}

const tinTaken = (tin: string) => new AppError(409, 'SUPPLIER_TIN_TAKEN', `Another supplier already has the TIN ${tin}`, { field: 'tin' });

function uniqueViolation(error: unknown, tin: string | null): unknown {
  if (tin && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return tinTaken(tin);
  return error;
}

async function assertTinFree(tx: Tx, companyId: string, tin: string | null, exceptId?: string) {
  if (!tin) return;
  const other = await tx.supplier.findFirst({ where: { companyId, tin, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (other) throw tinTaken(tin);
}

export async function findSupplier(db: Pick<Tx, 'supplier'>, id: string, ctx: { companyId: string | null }): Promise<Supplier> {
  const supplier = await db.supplier.findFirst({ where: { id, companyId: companyFilter(ctx) } });
  if (!supplier) throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found');
  return supplier;
}

/** GET /suppliers?q=&active=&page=: q matches the name (contains) or the start of the TIN / phone. */
export async function listSuppliers(query: ListSuppliersQuery, ctx: TenantContext): Promise<SupplierListDto> {
  const text = query.q;
  const where: Prisma.SupplierWhereInput = {
    companyId: companyFilter(ctx),
    ...(text
      ? { OR: [{ name: { contains: text, mode: 'insensitive' as const } }, { tin: { startsWith: text } }, { phone: { startsWith: text } }] }
      : {}),
    ...(query.active !== undefined ? { active: query.active } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where,
      include: withCount,
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { data: rows.map(toDto), page: query.page, pageSize: query.pageSize, total };
}

export async function getSupplier(id: string, ctx: TenantContext): Promise<SupplierDto> {
  const supplier = await findSupplier(prisma, id, ctx);
  const count = await prisma.supplierItemMap.count({ where: { supplierId: id } });
  return toDto({ ...supplier, _count: { itemMaps: count } });
}

export async function createSupplier(input: CreateSupplier, ctx: TenantContext): Promise<SupplierDto> {
  const companyId = requireCompany(ctx);
  const tin = input.tin ?? null;
  try {
    return await prisma.$transaction(async (tx) => {
      await assertTinFree(tx, companyId, tin);
      const created = await tx.supplier.create({ data: { companyId, ...supplierData(input) }, include: withCount });
      await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'Supplier', entityId: created.id, after: snapshot(created), ip: ctx.ip });
      return toDto(created);
    });
  } catch (error) {
    throw uniqueViolation(error, tin);
  }
}

export async function updateSupplier(id: string, input: UpdateSupplier, ctx: TenantContext): Promise<SupplierDto> {
  const companyId = requireCompany(ctx);
  const tin = input.tin ?? null;
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await findSupplier(tx, id, ctx);
      await assertTinFree(tx, companyId, tin, id);
      const updated = await tx.supplier.update({ where: { id }, data: supplierData(input), include: withCount });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Supplier',
        entityId: id,
        before: snapshot(before),
        after: snapshot(updated),
        ip: ctx.ip,
      });
      return toDto(updated);
    });
  } catch (error) {
    throw uniqueViolation(error, tin);
  }
}

/** PATCH /suppliers/:id/active: suppliers are deactivated, never deleted (their purchases stay). */
export async function setSupplierActive(id: string, active: boolean, ctx: TenantContext): Promise<SupplierDto> {
  requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    const before = await findSupplier(tx, id, ctx);
    const updated = await tx.supplier.update({ where: { id }, data: { active }, include: withCount });
    if (before.active !== active) {
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Supplier',
        entityId: id,
        before: { active: before.active },
        after: { active },
        reason: active ? 'Reactivated' : 'Deactivated',
        ip: ctx.ip,
      });
    }
    return toDto(updated);
  });
}

/**
 * The company's supplier with this TIN, created with `name` when there is none (RRA purchase inbox,
 * step 46). Idempotent and race-safe: INSERT … ON CONFLICT DO NOTHING on the partial unique index,
 * then read. An existing supplier keeps its name (and stays inactive if it was deactivated).
 */
export async function findOrCreateByTin(
  tx: Tx,
  input: { companyId: string; tin: string; name: string; userId?: string },
): Promise<{ supplier: Supplier; created: boolean }> {
  const name = input.name.trim().slice(0, 200) || input.tin;
  const inserted = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO "Supplier" ("companyId", "tin", "name", "updatedAt")
    VALUES (${input.companyId}::uuid, ${input.tin}, ${name}, now())
    ON CONFLICT ("companyId", "tin") WHERE "tin" IS NOT NULL DO NOTHING
    RETURNING "id"`;
  const supplier = await tx.supplier.findFirstOrThrow({ where: { companyId: input.companyId, tin: input.tin } });
  const created = inserted.length > 0;
  if (created) {
    await auditService.record(tx, {
      userId: input.userId,
      action: 'CREATE',
      entity: 'Supplier',
      entityId: supplier.id,
      after: snapshot(supplier),
      reason: 'Created from an RRA purchase',
    });
  }
  return { supplier, created };
}

export async function listItemMaps(id: string, ctx: TenantContext): Promise<{ data: SupplierItemMapDto[] }> {
  await findSupplier(prisma, id, ctx);
  return { data: await itemMaps.list(prisma, id) };
}

export async function upsertItemMap(id: string, input: UpsertSupplierItemMap, ctx: TenantContext): Promise<SupplierItemMapDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    await findSupplier(tx, id, ctx);
    const { previousItemId } = await itemMaps.upsert(tx, { supplierId: id, companyId, supplierItemCd: input.supplierItemCd, itemId: input.itemId });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: previousItemId ? 'UPDATE' : 'CREATE',
      entity: 'SupplierItemMap',
      entityId: `${id}:${input.supplierItemCd}`,
      before: previousItemId ? { itemId: previousItemId } : undefined,
      after: { supplierItemCd: input.supplierItemCd, itemId: input.itemId },
      ip: ctx.ip,
    });
    const rows = await itemMaps.list(tx, id);
    return rows.find((row) => row.supplierItemCd === input.supplierItemCd)!;
  });
}

/** Mappings are working data, not fiscal records: removing one only means the next purchase asks again. */
export async function deleteItemMap(id: string, supplierItemCd: string, ctx: TenantContext): Promise<void> {
  requireCompany(ctx);
  await prisma.$transaction(async (tx) => {
    await findSupplier(tx, id, ctx);
    const key = { supplierId_supplierItemCd: { supplierId: id, supplierItemCd } };
    const before = await tx.supplierItemMap.findUnique({ where: key });
    if (!before) throw new AppError(404, 'SUPPLIER_ITEM_MAP_NOT_FOUND', 'This supplier item code is not mapped');
    await tx.supplierItemMap.delete({ where: key });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'SupplierItemMap',
      entityId: `${id}:${supplierItemCd}`,
      before: { supplierItemCd, itemId: before.itemId },
      after: null,
      reason: 'Mapping removed',
      ip: ctx.ip,
    });
  });
}
