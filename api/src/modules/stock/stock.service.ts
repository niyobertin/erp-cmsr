/**
 * Stock reads (CMSR-43): balances, movements and the per-item availability used by the items module.
 * Every query filters by the caller's company and the branch set by branchScope.
 */
import { Prisma } from '@prisma/client';
import {
  addDaysIso,
  kigaliDayStart,
  stockDirection,
  type ItemStockDto,
  type ListStockBalancesQuery,
  type ListStockMovementsQuery,
  type StockBalanceListDto,
  type StockMovementDetailDto,
  type StockMovementDto,
  type StockMovementListDto,
  type StockRegistrationType,
  type StockSourceType,
} from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, type TenantContext } from '../../lib/tenant.js';
import { STOCK_MOVEMENT_SOURCE_TYPE } from './stock.onSent.js';
import { ensureDefaultWarehouse } from './warehouses.default.js';

type Tx = Prisma.TransactionClient;
export type StockContext = TenantContext & { branchId: string };

const movementInclude = {
  warehouse: { select: { name: true } },
  _count: { select: { lines: true } },
} satisfies Prisma.StockMovementInclude;

type MovementRow = Prisma.StockMovementGetPayload<{ include: typeof movementInclude }>;

export function toMovementDto(row: MovementRow): StockMovementDto {
  return {
    id: row.id,
    sarNo: row.sarNo,
    orgSarNo: row.orgSarNo,
    sarTyCd: row.sarTyCd,
    direction: stockDirection(row.sarTyCd) ?? 'IN',
    registrationType: row.registrationType as StockRegistrationType,
    occurredAt: row.occurredAt.toISOString(),
    sourceType: row.sourceType as StockSourceType,
    sourceId: row.sourceId,
    warehouseId: row.warehouseId,
    warehouseName: row.warehouse.name,
    custTin: row.custTin,
    custNm: row.custNm,
    totTaxblAmt: row.totTaxblAmt.toFixed(2),
    totTaxAmt: row.totTaxAmt.toFixed(2),
    totAmt: row.totAmt.toFixed(2),
    remark: row.remark,
    syncStatus: row.syncStatus,
    syncError: row.syncError,
    lineCount: row._count.lines,
    createdAt: row.createdAt.toISOString(),
  };
}

/* ---------- Balances ---------- */

type BalanceRow = {
  itemId: string;
  itemCd: string;
  name: string;
  qtyUnitCd: string;
  pkgUnitCd: string;
  safetyQty: Prisma.Decimal | null;
  warehouseId: string;
  warehouseName: string;
  qty: Prisma.Decimal;
  avgCost: Prisma.Decimal;
};

/**
 * GET /stock/balances: one row per stocked item (not services) and warehouse of the branch, including
 * items that never moved (qty 0). Deactivated items appear only while they still hold stock.
 * lowOnly keeps items with a safety quantity whose qty ≤ safetyQty.
 */
export async function listBalances(query: ListStockBalancesQuery, ctx: StockContext): Promise<StockBalanceListDto> {
  const companyId = companyFilter(ctx);
  const branch = await prisma.branch.findFirst({ where: { id: ctx.branchId, companyId }, select: { id: true, companyId: true } });
  if (!branch) return { data: [], page: query.page, pageSize: query.pageSize, total: 0 };
  await prisma.$transaction((tx) => ensureDefaultWarehouse(tx, branch));

  const conditions: Prisma.Sql[] = [
    Prisma.sql`i."companyId" = ${companyId}::uuid`,
    Prisma.sql`i."itemTyCd" <> 'SERVICE'`,
    Prisma.sql`w."branchId" = ${branch.id}::uuid`,
    Prisma.sql`(i."active" OR COALESCE(b."qty", 0) <> 0)`,
  ];
  if (query.warehouseId) conditions.push(Prisma.sql`w."id" = ${query.warehouseId}::uuid`);
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
    conditions.push(Prisma.sql`(i."name" ILIKE ${like} OR i."itemCd" ILIKE ${like} OR i."barcode" ILIKE ${like})`);
  }
  if (query.lowOnly) conditions.push(Prisma.sql`(i."safetyQty" IS NOT NULL AND COALESCE(b."qty", 0) <= i."safetyQty")`);
  const where = Prisma.join(conditions, ' AND ');
  const from = Prisma.sql`FROM "Item" i CROSS JOIN "Warehouse" w
    LEFT JOIN "StockBalance" b ON b."itemId" = i."id" AND b."warehouseId" = w."id"`;

  const [rows, counted] = await Promise.all([
    prisma.$queryRaw<BalanceRow[]>`
      SELECT i."id"::text AS "itemId", i."itemCd", i."name", i."qtyUnitCd", i."pkgUnitCd", i."safetyQty",
             w."id"::text AS "warehouseId", w."name" AS "warehouseName",
             COALESCE(b."qty", 0) AS "qty", COALESCE(b."avgCost", 0) AS "avgCost"
      ${from} WHERE ${where}
      ORDER BY i."name" ASC, i."itemCd" ASC, w."isDefault" DESC, w."name" ASC
      LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
    prisma.$queryRaw<{ total: bigint }[]>`SELECT COUNT(*)::bigint AS "total" ${from} WHERE ${where}`,
  ]);
  return {
    data: rows.map((row) => {
      const qty = new Prisma.Decimal(row.qty);
      const safety = row.safetyQty === null ? null : new Prisma.Decimal(row.safetyQty);
      return {
        itemId: row.itemId,
        itemCd: row.itemCd,
        name: row.name,
        qtyUnitCd: row.qtyUnitCd,
        pkgUnitCd: row.pkgUnitCd,
        warehouseId: row.warehouseId,
        warehouseName: row.warehouseName,
        qty: qty.toFixed(3),
        safetyQty: safety === null ? null : safety.toFixed(2),
        low: safety !== null && qty.lessThanOrEqualTo(safety),
        avgCost: new Prisma.Decimal(row.avgCost).toFixed(2),
      };
    }),
    page: query.page,
    pageSize: query.pageSize,
    total: Number(counted[0]?.total ?? 0),
  };
}

/* ---------- Movements ---------- */

export async function listMovements(query: ListStockMovementsQuery, ctx: StockContext): Promise<StockMovementListDto> {
  const where: Prisma.StockMovementWhereInput = {
    companyId: companyFilter(ctx),
    branchId: ctx.branchId,
    ...(query.itemId ? { lines: { some: { itemId: query.itemId } } } : {}),
    ...(query.sarTyCd ? { sarTyCd: query.sarTyCd } : {}),
    ...(query.sourceType ? { sourceType: query.sourceType } : {}),
    ...(query.from || query.to
      ? {
          occurredAt: {
            ...(query.from ? { gte: kigaliDayStart(query.from) } : {}),
            ...(query.to ? { lt: kigaliDayStart(addDaysIso(query.to, 1)) } : {}),
          },
        }
      : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({
      where,
      include: movementInclude,
      orderBy: { sarNo: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { data: rows.map(toMovementDto), page: query.page, pageSize: query.pageSize, total };
}

/** One movement with its lines and its VSDC messages. Works inside or outside a transaction. */
export async function movementDetail(db: Tx, id: string, ctx: StockContext): Promise<StockMovementDetailDto> {
  const row = await db.stockMovement.findFirst({
    where: { id, companyId: companyFilter(ctx), branchId: ctx.branchId },
    include: {
      ...movementInclude,
      lines: { orderBy: { itemSeq: 'asc' }, include: { item: { select: { itemCd: true, name: true, qtyUnitCd: true } } } },
      adjustment: { select: { reason: true } },
    },
  });
  if (!row) throw new AppError(404, 'STOCK_MOVEMENT_NOT_FOUND', 'Stock movement not found');
  const outbox = await db.outbox.findMany({
    where: { sourceType: STOCK_MOVEMENT_SOURCE_TYPE, sourceId: row.id },
    orderBy: { id: 'asc' },
    select: { id: true, endpoint: true, status: true, dependsOn: true, lastResultCd: true, lastError: true, sentAt: true },
  });
  return {
    ...toMovementDto(row),
    adjustmentReason: row.adjustment?.reason ?? null,
    lines: row.lines.map((line) => ({
      itemSeq: line.itemSeq,
      itemId: line.itemId,
      itemCd: line.item.itemCd,
      name: line.item.name,
      qtyUnitCd: line.item.qtyUnitCd,
      qty: line.qty.toFixed(3),
      unitPrice: line.unitPrice.toFixed(2),
      taxTyCd: line.taxTyCd,
      taxableAmt: line.taxableAmt.toFixed(2),
      taxAmt: line.taxAmt.toFixed(2),
      totalAmt: line.totalAmt.toFixed(2),
      batchId: line.batchId,
      expiryDate: line.expiryDate ? line.expiryDate.toISOString().slice(0, 10) : null,
      balanceAfter: line.balanceAfter.toFixed(3),
    })),
    outbox: outbox.map((message) => ({
      id: message.id.toString(),
      endpoint: message.endpoint,
      status: message.status,
      dependsOn: message.dependsOn?.toString() ?? null,
      lastResultCd: message.lastResultCd,
      lastError: message.lastError,
      sentAt: message.sentAt?.toISOString() ?? null,
    })),
  };
}

export const getMovement = (id: string, ctx: StockContext) => movementDetail(prisma, id, ctx);

/* ---------- Availability (items module) ---------- */

/** Stock on hand of one item in a branch (all its warehouses), 3 decimals. */
export async function availableQty(db: Tx, itemId: string, branchId: string): Promise<string> {
  const sum = await db.stockBalance.aggregate({ where: { itemId, warehouse: { branchId } }, _sum: { qty: true } });
  return (sum._sum.qty ?? new Prisma.Decimal(0)).toFixed(3);
}

/** GET /items/:id/stock: the item's stock in each active branch of the company the user is assigned to. */
export async function itemStockByBranch(itemId: string, companyId: string, branchIds: string[]): Promise<ItemStockDto[]> {
  const branches = await prisma.branch.findMany({
    where: { companyId, id: { in: branchIds }, active: true },
    select: { id: true, name: true, bhfId: true },
    orderBy: { bhfId: 'asc' },
  });
  if (branches.length === 0) return [];
  const sums = await prisma.stockBalance.groupBy({
    by: ['warehouseId'],
    where: { itemId, warehouse: { branchId: { in: branches.map((branch) => branch.id) } } },
    _sum: { qty: true },
  });
  const warehouses = await prisma.warehouse.findMany({
    where: { id: { in: sums.map((row) => row.warehouseId) } },
    select: { id: true, branchId: true },
  });
  const branchOf = new Map(warehouses.map((row) => [row.id, row.branchId]));
  const perBranch = new Map<string, Prisma.Decimal>();
  for (const row of sums) {
    const branchId = branchOf.get(row.warehouseId);
    if (!branchId) continue;
    perBranch.set(branchId, (perBranch.get(branchId) ?? new Prisma.Decimal(0)).plus(row._sum.qty ?? 0));
  }
  return branches.map((branch) => ({
    branchId: branch.id,
    branchName: branch.name,
    bhfId: branch.bhfId,
    quantity: (perBranch.get(branch.id) ?? new Prisma.Decimal(0)).toFixed(3),
  }));
}
