/**
 * The default warehouse of a branch (CMSR-43). No app config or HTTP imports, so the RRA branch sync in
 * the worker (`@cmsr/api/jobs`) can create it for the branches it adds.
 */
import type { Prisma, Warehouse } from '@prisma/client';

export const DEFAULT_WAREHOUSE_NAME = 'Main warehouse';

/** Creates the branch's default warehouse if it has none (idempotent, safe under concurrency). */
export async function ensureDefaultWarehouse(tx: Prisma.TransactionClient, branch: { id: string; companyId: string }): Promise<Warehouse> {
  await tx.$executeRaw`
    INSERT INTO "Warehouse" ("companyId", "branchId", "name", "isDefault")
    VALUES (${branch.companyId}::uuid, ${branch.id}::uuid, ${DEFAULT_WAREHOUSE_NAME}, true)
    ON CONFLICT DO NOTHING`;
  const warehouse = await tx.warehouse.findFirst({ where: { branchId: branch.id, isDefault: true } });
  if (!warehouse) throw new Error(`Branch ${branch.id} has no default warehouse`);
  return warehouse;
}
