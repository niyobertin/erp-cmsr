import type { Prisma } from '@prisma/client';
import { AppError } from '../../lib/errors.js';
import { ensureDefaultWarehouse } from '../stock/warehouses.default.js';

type Tx = Prisma.TransactionClient;

/**
 * The warehouse a sale takes stock from: the given one (it must belong to the sale's branch and be
 * active), else the branch's default warehouse (created on first use).
 */
export async function saleWarehouseId(tx: Tx, input: { branchId: string; companyId: string; warehouseId?: string | null }): Promise<string> {
  if (input.warehouseId) {
    const warehouse = await tx.warehouse.findFirst({ where: { id: input.warehouseId, branchId: input.branchId, active: true }, select: { id: true } });
    if (!warehouse) throw new AppError(422, 'WAREHOUSE_INVALID', 'Choose an active warehouse of this branch', { field: 'warehouseId' });
    return warehouse.id;
  }
  return (await ensureDefaultWarehouse(tx, { id: input.branchId, companyId: input.companyId })).id;
}
