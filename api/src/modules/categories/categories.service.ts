/**
 * Item categories (CMSR-36): a tree per company. Writes take a per-company advisory lock so two moves
 * running at once cannot build a cycle between them. Categories are deactivated, never deleted.
 */
import { Prisma, type Category } from '@prisma/client';
import type { CategoryDto, CreateCategory, ListCategoriesQuery, UpdateCategory } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';

type Tx = Prisma.TransactionClient;

const lockCompany = (tx: Tx, companyId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`categories:${companyId}`}, 0))`;

function nameTaken(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return new AppError(409, 'CATEGORY_NAME_TAKEN', 'Another category at this level already has this name', { field: 'name' });
  }
  if (error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes('Category_sibling_name_key')) {
    return new AppError(409, 'CATEGORY_NAME_TAKEN', 'Another category at this level already has this name', { field: 'name' });
  }
  return error;
}

/** The whole tree (active only unless includeInactive), children sorted by name. */
export async function tree(query: ListCategoriesQuery, ctx: TenantContext): Promise<CategoryDto[]> {
  const companyId = companyFilter(ctx);
  const [rows, counts] = await Promise.all([
    prisma.category.findMany({ where: { companyId, ...(query.includeInactive ? {} : { active: true }) }, orderBy: { name: 'asc' } }),
    prisma.item.groupBy({ by: ['categoryId'], where: { companyId, categoryId: { not: null } }, _count: { _all: true } }),
  ]);
  const itemCount = new Map(counts.map((row) => [row.categoryId, row._count._all]));
  const nodes = new Map<string, CategoryDto>(
    rows.map((row) => [row.id, { id: row.id, name: row.name, parentId: row.parentId, active: row.active, itemCount: itemCount.get(row.id) ?? 0, children: [] }]),
  );
  const roots: CategoryDto[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    // A child of an inactive (hidden) parent is shown at the top level so it stays reachable.
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

async function loadCategory(tx: Tx, id: string, companyId: string): Promise<Category> {
  const category = await tx.category.findFirst({ where: { id, companyId } });
  if (!category) throw new AppError(404, 'CATEGORY_NOT_FOUND', 'Category not found');
  return category;
}

async function assertParent(tx: Tx, parentId: string | null | undefined, companyId: string): Promise<string | null> {
  if (!parentId) return null;
  const parent = await tx.category.findFirst({ where: { id: parentId, companyId }, select: { id: true, active: true } });
  if (!parent) throw new AppError(422, 'CATEGORY_PARENT_INVALID', 'The parent category does not exist', { field: 'parentId' });
  if (!parent.active) throw new AppError(422, 'CATEGORY_PARENT_INACTIVE', 'The parent category is inactive', { field: 'parentId' });
  return parent.id;
}

/**
 * 409 CATEGORY_CYCLE when `parentId` is the category itself or one of its descendants: walks up from
 * the new parent to the root (the tree has no cycle, so the walk ends).
 */
export async function assertNoCycle(tx: Tx, id: string, parentId: string | null): Promise<void> {
  let current = parentId;
  const seen = new Set<string>();
  while (current) {
    if (current === id || seen.has(current)) {
      throw new AppError(409, 'CATEGORY_CYCLE', 'A category cannot be moved under itself or one of its subcategories', { field: 'parentId' });
    }
    seen.add(current);
    const row = await tx.category.findUnique({ where: { id: current }, select: { parentId: true } });
    current = row?.parentId ?? null;
  }
}

const dto = (row: Category): CategoryDto => ({ id: row.id, name: row.name, parentId: row.parentId, active: row.active, itemCount: 0, children: [] });
const snapshot = (row: Category) => ({ name: row.name, parentId: row.parentId, active: row.active });

export async function create(input: CreateCategory, ctx: TenantContext): Promise<CategoryDto> {
  const companyId = requireCompany(ctx);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      const parentId = await assertParent(tx, input.parentId, companyId);
      const row = await tx.category.create({ data: { companyId, name: input.name, parentId } });
      await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'Category', entityId: row.id, after: snapshot(row), ip: ctx.ip });
      return dto(row);
    });
  } catch (error) {
    throw nameTaken(error);
  }
}

/** Rename and/or move. Moving under itself or a descendant answers 409 CATEGORY_CYCLE. */
export async function update(id: string, input: UpdateCategory, ctx: TenantContext): Promise<CategoryDto> {
  const companyId = requireCompany(ctx);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockCompany(tx, companyId);
      const before = await loadCategory(tx, id, companyId);
      const parentId = input.parentId === undefined ? before.parentId : input.parentId;
      if (parentId !== before.parentId) {
        await assertNoCycle(tx, id, parentId);
        await assertParent(tx, parentId, companyId);
      }
      const after = await tx.category.update({ where: { id }, data: { name: input.name, parentId } });
      await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Category', entityId: id, before: snapshot(before), after: snapshot(after), ip: ctx.ip });
      return dto(after);
    });
  } catch (error) {
    throw nameTaken(error);
  }
}

/**
 * PATCH /categories/:id/active. A category with active subcategories cannot be deactivated (409
 * CATEGORY_HAS_ACTIVE_CHILDREN); reactivating needs an active parent. Items keep their category.
 */
export async function setActive(id: string, active: boolean, ctx: TenantContext): Promise<CategoryDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    await lockCompany(tx, companyId);
    const before = await loadCategory(tx, id, companyId);
    if (before.active === active) return dto(before);
    if (!active && (await tx.category.count({ where: { parentId: id, active: true } })) > 0) {
      throw new AppError(409, 'CATEGORY_HAS_ACTIVE_CHILDREN', 'Deactivate or move its subcategories first');
    }
    if (active && before.parentId) await assertParent(tx, before.parentId, companyId);
    const after = await tx.category.update({ where: { id }, data: { active } });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Category', entityId: id, before: { active: before.active }, after: { active }, ip: ctx.ip });
    return dto(after);
  });
}

/** For the items module: the category must belong to the company and be active (422 otherwise). */
export async function assertUsable(tx: Tx, categoryId: string | null | undefined, companyId: string, currentId?: string | null): Promise<void> {
  if (!categoryId) return;
  const category = await tx.category.findFirst({ where: { id: categoryId, companyId }, select: { active: true } });
  if (!category) throw new AppError(422, 'CATEGORY_INVALID', 'Choose an existing category', { field: 'categoryId' });
  // An item already filed in a category that was deactivated later may keep it.
  if (!category.active && categoryId !== currentId) throw new AppError(422, 'CATEGORY_INACTIVE', 'This category is inactive', { field: 'categoryId' });
}
