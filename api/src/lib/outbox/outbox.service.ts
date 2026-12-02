/**
 * OutboxService (CMSR-31, AGENTS.md §5 "Outbox"). VSDC writes other than receipts (saveItems,
 * saveStockItems, saveStockMaster, savePurchases, …) are inserted here **in the caller's transaction**,
 * so the business change and its VSDC message commit or roll back together. The worker sends them
 * per device in strict id order (outbox.processor.ts).
 */
import { Prisma } from '@prisma/client';
import { OUTBOX_STATUSES, type ListOutboxQuery, type OutboxCountsDto, type OutboxListDto, type OutboxRowDto, type OutboxStatus } from '@cmsr/shared';
import * as auditService from '../auditService.js';
import { AppError } from '../errors.js';
import { prisma } from '../prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../tenant.js';

export type EnqueueInput = {
  deviceId: string;
  /** VSDC path, e.g. "/items/saveItems". */
  endpoint: string;
  /** Request body without tin/bhfId (the worker adds the device's). */
  payload: Prisma.InputJsonValue;
  /** Outbox id that must be SENT first (e.g. saveStockMaster after its saveStockItems). */
  dependsOn?: bigint | null;
  /** Business record the message belongs to; onSent marks it synced. */
  sourceType: string;
  sourceId: string;
};

/**
 * Queues one VSDC write. `tx` must be the caller's open transaction: there is deliberately no
 * variant that opens its own, so an outbox row can never exist without its business change.
 */
export async function enqueue(tx: Prisma.TransactionClient, input: EnqueueInput): Promise<bigint> {
  if (!input.endpoint.startsWith('/')) throw new Error(`Outbox endpoint must be a VSDC path: ${input.endpoint}`);
  const device = await tx.device.findUnique({ where: { id: input.deviceId }, select: { branchId: true, branch: { select: { companyId: true } } } });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  if (input.dependsOn != null) {
    const parent = await tx.outbox.findUnique({ where: { id: input.dependsOn }, select: { id: true } });
    if (!parent) throw new Error(`Outbox dependsOn ${input.dependsOn} does not exist`);
  }
  const row = await tx.outbox.create({
    data: {
      companyId: device.branch.companyId,
      branchId: device.branchId,
      deviceId: input.deviceId,
      endpoint: input.endpoint,
      payload: input.payload,
      dependsOn: input.dependsOn ?? null,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
    },
    select: { id: true },
  });
  return row.id;
}

type OutboxRow = Prisma.OutboxGetPayload<object>;

export function toDto(row: OutboxRow): OutboxRowDto {
  return {
    id: row.id.toString(),
    deviceId: row.deviceId,
    branchId: row.branchId,
    endpoint: row.endpoint,
    payload: row.payload,
    dependsOn: row.dependsOn?.toString() ?? null,
    status: row.status as OutboxStatus,
    attempts: row.attempts,
    lastError: row.lastError,
    lastResultCd: row.lastResultCd,
    nextTryAt: row.nextTryAt?.toISOString() ?? null,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
  };
}

/** The company's queue, newest first, with a count per status (sidebar badge, tabs). */
export async function list(query: ListOutboxQuery, ctx: TenantContext): Promise<OutboxListDto> {
  const companyId = companyFilter(ctx);
  const where: Prisma.OutboxWhereInput = {
    companyId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.sourceType ? { sourceType: query.sourceType } : {}),
  };
  const [rows, total, grouped] = await Promise.all([
    prisma.outbox.findMany({
      where,
      // Pending work reads in sending order; history (SENT / DEAD) newest first.
      orderBy: { id: query.status === 'PENDING' || query.status === 'FAILED' ? 'asc' : 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.outbox.count({ where }),
    prisma.outbox.groupBy({
      by: ['status'],
      where: { companyId, ...(query.sourceType ? { sourceType: query.sourceType } : {}) },
      _count: { _all: true },
    }),
  ]);
  const counts = Object.fromEntries(OUTBOX_STATUSES.map((status) => [status, 0])) as OutboxCountsDto;
  for (const group of grouped) counts[group.status as OutboxStatus] = group._count._all;
  return { data: rows.map(toDto), page: query.page, pageSize: query.pageSize, total, counts };
}

/**
 * Manual retry of a FAILED or DEAD row: back to PENDING with a fresh attempt budget, due now.
 * The worker picks it up on its next tick (≤ 10 s), still in id order.
 */
export async function retry(id: bigint, ctx: TenantContext): Promise<OutboxRowDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    const row = await tx.outbox.findFirst({ where: { id, companyId } });
    if (!row) throw new AppError(404, 'OUTBOX_NOT_FOUND', 'Queue entry not found');
    if (row.status === 'SENT') throw new AppError(409, 'OUTBOX_ALREADY_SENT', 'This entry was already accepted by the VSDC');
    if (row.status === 'PENDING') throw new AppError(409, 'OUTBOX_ALREADY_PENDING', 'This entry is already waiting to be sent');
    const updated = await tx.outbox.update({ where: { id }, data: { status: 'PENDING', attempts: 0, nextTryAt: null } });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Outbox',
      entityId: id.toString(),
      before: { status: row.status, attempts: row.attempts, lastError: row.lastError, lastResultCd: row.lastResultCd },
      after: { status: 'PENDING', attempts: 0 },
      reason: 'Manual retry',
      ip: ctx.ip,
    });
    return toDto(updated);
  });
}
