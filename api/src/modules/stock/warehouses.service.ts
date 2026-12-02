/**
 * Warehouses (CMSR-43). Every branch has one default warehouse ("Main warehouse"): created with the
 * branch (organisation service, RRA branch sync) and, for branches created any other way, on first use.
 */
import type { Prisma, Warehouse } from '@prisma/client';
import type { WarehouseDto } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { ensureDefaultWarehouse } from './warehouses.default.js';

export { DEFAULT_WAREHOUSE_NAME, ensureDefaultWarehouse } from './warehouses.default.js';

type Tx = Prisma.TransactionClient;

export const toWarehouseDto = (row: Warehouse): WarehouseDto => ({
  id: row.id,
  branchId: row.branchId,
  name: row.name,
  isDefault: row.isDefault,
  active: row.active,
});

/**
 * The warehouse a movement is posted to: the given one when it belongs to the branch and is active,
 * else the branch's default warehouse. Another branch's warehouse answers 404 (branch isolation).
 */
export async function resolveWarehouse(tx: Tx, branchId: string, warehouseId?: string | null): Promise<Warehouse> {
  if (warehouseId) {
    const warehouse = await tx.warehouse.findFirst({ where: { id: warehouseId, branchId } });
    if (!warehouse) throw new AppError(404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found', { field: 'warehouseId' });
    if (!warehouse.active) throw new AppError(422, 'WAREHOUSE_INACTIVE', `${warehouse.name} is deactivated`, { field: 'warehouseId' });
    return warehouse;
  }
  const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { id: true, companyId: true } });
  if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
  return ensureDefaultWarehouse(tx, branch);
}

/** GET /stock/warehouses: the branch's warehouses, default first. */
export async function listWarehouses(branchId: string): Promise<WarehouseDto[]> {
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, companyId: true } });
  if (!branch) return [];
  await prisma.$transaction((tx) => ensureDefaultWarehouse(tx, branch));
  const rows = await prisma.warehouse.findMany({ where: { branchId }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  return rows.map(toWarehouseDto);
}
