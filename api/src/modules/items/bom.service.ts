/**
 * Bill of materials (CMSR-37). PUT replaces the whole list in one transaction under a per-company
 * advisory lock, so two saves running at once cannot build a cycle between them (A→B and B→A).
 * Rules: the parent is a raw material or finished product; components exist in the company, are
 * active, are not services, are not the parent, and no component's own BOM leads back to the parent.
 */
import { Prisma, type Item } from '@prisma/client';
import { bomUnitCost, money, type BomDto, type ReplaceComponents } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';
import { enqueueItemComposition } from './item.composition.js';

type Tx = Prisma.TransactionClient;

const lockCompany = (tx: Tx, companyId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bom:${companyId}`}, 0))`;

async function loadParent(db: Tx, id: string, companyId: string): Promise<Item> {
  const item = await db.item.findFirst({ where: { id, companyId } });
  if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found');
  return item;
}

export async function getBom(db: Tx, parent: Item): Promise<BomDto> {
  const rows = await db.itemComponent.findMany({
    where: { parentItemId: parent.id },
    include: { component: { select: { itemCd: true, name: true, qtyUnitCd: true, active: true, costPrice: true } } },
    orderBy: { component: { name: 'asc' } },
  });
  return {
    parentItemId: parent.id,
    components: rows.map((row) => ({
      componentItemId: row.componentItemId,
      itemCd: row.component.itemCd,
      name: row.component.name,
      qtyUnitCd: row.component.qtyUnitCd,
      active: row.component.active,
      qty: row.qty.toFixed(3),
      costPrice: row.component.costPrice.toFixed(2),
      lineCost: money(row.qty.times(row.component.costPrice).toString()).toFixed(2),
    })),
    unitCost: bomUnitCost(rows.map((row) => ({ qty: row.qty.toString(), costPrice: row.component.costPrice.toString() }))).toFixed(2),
  };
}

export async function listComponents(id: string, ctx: TenantContext): Promise<BomDto> {
  return getBom(prisma, await loadParent(prisma, id, companyFilter(ctx)));
}

/**
 * 409 BOM_CYCLE when the parent is reachable from one of the new components through the stored BOMs
 * (depth-first over ItemComponent). Returns the path for the error message, e.g. A → B → A.
 */
export async function findCycle(tx: Tx, parentId: string, componentIds: string[]): Promise<string[] | null> {
  const childrenOf = new Map<string, string[]>();
  const children = async (id: string) => {
    let known = childrenOf.get(id);
    if (!known) {
      known = (await tx.itemComponent.findMany({ where: { parentItemId: id }, select: { componentItemId: true } })).map((row) => row.componentItemId);
      childrenOf.set(id, known);
    }
    return known;
  };
  const visited = new Set<string>();
  const walk = async (id: string, path: string[]): Promise<string[] | null> => {
    if (id === parentId) return [...path, id];
    if (visited.has(id)) return null;
    visited.add(id);
    for (const child of await children(id)) {
      const found = await walk(child, [...path, id]);
      if (found) return found;
    }
    return null;
  };
  for (const componentId of componentIds) {
    const found = await walk(componentId, [parentId]);
    if (found) return found;
  }
  return null;
}

export async function replaceComponents(id: string, input: ReplaceComponents, ctx: TenantContext): Promise<BomDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    await lockCompany(tx, companyId);
    const parent = await loadParent(tx, id, companyId);
    if (parent.itemTyCd === 'SERVICE') {
      throw new AppError(422, 'BOM_PARENT_SERVICE', 'A service has no composition: only raw materials and finished products do');
    }
    const ids = input.components.map((line) => line.componentItemId);
    if (ids.includes(parent.id)) {
      throw new AppError(409, 'BOM_SELF_REFERENCE', 'An item cannot be a component of itself', { field: 'componentItemId', componentItemId: parent.id });
    }
    const components = new Map((await tx.item.findMany({ where: { id: { in: ids }, companyId } })).map((item) => [item.id, item]));
    const before = await getBom(tx, parent);
    const kept = new Set(before.components.map((line) => line.componentItemId));
    for (const componentId of ids) {
      const component = components.get(componentId);
      if (!component) throw new AppError(422, 'BOM_COMPONENT_NOT_FOUND', 'A component does not exist', { field: 'componentItemId', componentItemId: componentId });
      if (component.itemTyCd === 'SERVICE') {
        throw new AppError(422, 'BOM_COMPONENT_SERVICE', `${component.name} is a service and cannot be a component`, { field: 'componentItemId', componentItemId: componentId });
      }
      // An inactive component already in the list may stay; it cannot be added.
      if (!component.active && !kept.has(componentId)) {
        throw new AppError(422, 'BOM_COMPONENT_INACTIVE', `${component.name} is deactivated`, { field: 'componentItemId', componentItemId: componentId });
      }
    }
    const cycle = await findCycle(tx, parent.id, ids);
    if (cycle) {
      const names = new Map<string, string>([[parent.id, parent.itemCd]]);
      for (const row of await tx.item.findMany({ where: { id: { in: cycle } }, select: { id: true, itemCd: true } })) names.set(row.id, row.itemCd);
      const path = cycle.map((step) => names.get(step) ?? step).join(' → ');
      throw new AppError(409, 'BOM_CYCLE', `This composition would make the item part of itself: ${path}`, { path: cycle });
    }

    await tx.itemComponent.deleteMany({ where: { parentItemId: parent.id } });
    if (input.components.length > 0) {
      await tx.itemComponent.createMany({
        data: input.components.map((line) => ({ parentItemId: parent.id, componentItemId: line.componentItemId, qty: line.qty })),
      });
    }
    const after = await getBom(tx, parent);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'ItemComponent',
      entityId: parent.id,
      before: before.components.map(({ itemCd, qty }) => ({ itemCd, qty })),
      after: after.components.map(({ itemCd, qty }) => ({ itemCd, qty })),
      ip: ctx.ip,
    });
    if (config.FEATURE_SEND_ITEM_COMPOSITION) await enqueueItemComposition(tx, parent, after, ctx.userId);
    return after;
  });
}
