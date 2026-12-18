/**
 * Ordered outbox processor (CMSR-31, RRA #72/#73). Run by the worker (apps/worker) as a BullMQ job per
 * device; it never reads the app config, so the worker imports it through `@cmsr/api/jobs`.
 *
 * Rules, for one device at a time (Postgres advisory lock per device):
 *  - rows are sent strictly by id; the run stops at the first row that is not due yet (nextTryAt in
 *    the future) or whose `dependsOn` row is not SENT, so nothing overtakes it
 *  - 000 / 001 → SENT, and the onSent handler of its sourceType marks the source synced (same tx)
 *  - 910–912 (request bugs) → DEAD at once; after OUTBOX_MAX_ATTEMPTS attempts → DEAD. Managers are
 *    notified ("outbox.dead"). A DEAD row leaves the queue; rows that depend on it wait for a retry
 *  - any other failure (timeout, network, other code) → FAILED with back-off 10 s, 30 s, 2 min,
 *    10 min, 30 min, then hourly, and the run stops (strict order)
 */
import { requireTin } from '../tin.js';
import { Prisma, type PrismaClient } from '@prisma/client';
import { OUTBOX, describeVsdcResult, isVsdcSuccess, outboxBackoffMs, type OutboxDeadEvent, type OutboxStatus } from '@cmsr/shared';
import { VsdcClient, VsdcUnavailableError } from '../vsdc/client.js';

export type OutboxJobRow = {
  id: bigint;
  deviceId: string;
  branchId: string;
  endpoint: string;
  payload: Prisma.JsonValue;
  dependsOn: bigint | null;
  status: OutboxStatus;
  attempts: number;
  nextTryAt: Date | null;
  sourceType: string;
  sourceId: string;
};

export type SendResult = { resultCd: string; resultMsg: string };

export interface OutboxStore {
  /** PENDING / FAILED rows of the device after `afterId`, by id. */
  nextRows(deviceId: string, afterId: bigint | null, limit: number): Promise<OutboxJobRow[]>;
  statusOf(id: bigint): Promise<OutboxStatus | null>;
  markSent(row: OutboxJobRow, result: SendResult, at: Date): Promise<void>;
  markFailed(row: OutboxJobRow, update: { attempts: number; nextTryAt: Date; lastError: string; lastResultCd: string | null }): Promise<void>;
  markDead(row: OutboxJobRow, update: { attempts: number; lastError: string; lastResultCd: string | null }): Promise<void>;
}

export interface OutboxDeps {
  store: OutboxStore;
  /** Sends one row; throws VsdcUnavailableError (or any error) when the VSDC did not answer. */
  send(row: OutboxJobRow): Promise<SendResult>;
  now(): Date;
  maxAttempts: number;
  notifyDead(event: OutboxDeadEvent): Promise<void>;
  /** Runs fn only if this process holds the device's lock; returns null when another holds it. */
  withDeviceLock<T>(deviceId: string, fn: () => Promise<T>): Promise<T | null>;
  batchSize?: number;
}

export type OutboxRunResult = {
  sent: number;
  failed: number;
  dead: number;
  /** Why the run stopped before the queue was empty. */
  stoppedAt?: { id: string; reason: 'NOT_DUE' | 'DEPENDENCY' | 'FAILED' };
  locked?: boolean;
};

/** Handlers that mark the business record synced once its message is SENT, by Outbox.sourceType. */
export type OnSentHandler = (tx: Prisma.TransactionClient, row: OutboxJobRow) => Promise<void>;
const onSentHandlers = new Map<string, OnSentHandler>();

/** Each module that queues VSDC writes registers how its source is marked synced (e.g. Item.syncStatus). */
export function registerOnSent(sourceType: string, handler: OnSentHandler): void {
  onSentHandlers.set(sourceType, handler);
}
export function unregisterOnSent(sourceType: string): void {
  onSentHandlers.delete(sourceType);
}

/**
 * Handlers that mark the business record failed when its message goes DEAD (e.g. Item.syncStatus
 * FAILED with the last error), by Outbox.sourceType. Run in the same transaction as the DEAD update.
 */
export type OnDeadHandler = (tx: Prisma.TransactionClient, row: OutboxJobRow, failure: { lastError: string; lastResultCd: string | null }) => Promise<void>;
const onDeadHandlers = new Map<string, OnDeadHandler>();

export function registerOnDead(sourceType: string, handler: OnDeadHandler): void {
  onDeadHandlers.set(sourceType, handler);
}
export function unregisterOnDead(sourceType: string): void {
  onDeadHandlers.delete(sourceType);
}

/**
 * Generic onSent handler for a source table with a `syncStatus` column: sets it to 'SENT'.
 * The table name is fixed by the registering module, never taken from the row.
 */
export function syncStatusHandler(table: string): OnSentHandler {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(table)) throw new Error(`Invalid table name: ${table}`);
  return async (tx, row) => {
    await tx.$executeRaw`UPDATE ${Prisma.raw(`"${table}"`)} SET "syncStatus" = 'SENT' WHERE "id"::text = ${row.sourceId}`;
  };
}

const describeFailure = (error: unknown) =>
  error instanceof VsdcUnavailableError ? error.message : error instanceof Error ? `VSDC call failed: ${error.message}` : 'VSDC call failed';

export async function processDeviceOutbox(deviceId: string, deps: OutboxDeps): Promise<OutboxRunResult> {
  const locked = await deps.withDeviceLock(deviceId, () => drain(deviceId, deps));
  return locked ?? { sent: 0, failed: 0, dead: 0, locked: true };
}

async function drain(deviceId: string, deps: OutboxDeps): Promise<OutboxRunResult> {
  const result: OutboxRunResult = { sent: 0, failed: 0, dead: 0 };
  const batchSize = deps.batchSize ?? 50;
  let afterId: bigint | null = null;
  for (;;) {
    const rows = await deps.store.nextRows(deviceId, afterId, batchSize);
    if (rows.length === 0) return result;
    for (const row of rows) {
      afterId = row.id;
      const now = deps.now();
      if (row.nextTryAt && row.nextTryAt.getTime() > now.getTime()) {
        result.stoppedAt = { id: row.id.toString(), reason: 'NOT_DUE' };
        return result;
      }
      if (row.dependsOn != null && (await deps.store.statusOf(row.dependsOn)) !== 'SENT') {
        result.stoppedAt = { id: row.id.toString(), reason: 'DEPENDENCY' };
        return result;
      }

      const attempts = row.attempts + 1;
      let outcome: SendResult | null = null;
      let lastError: string;
      try {
        outcome = await deps.send(row);
        lastError = describeVsdcResult(outcome.resultCd, outcome.resultMsg).message;
      } catch (error) {
        lastError = describeFailure(error);
      }

      if (outcome && isVsdcSuccess(outcome.resultCd)) {
        await deps.store.markSent(row, outcome, deps.now());
        result.sent += 1;
        continue;
      }

      const lastResultCd = outcome?.resultCd ?? null;
      const terminal = outcome ? describeVsdcResult(outcome.resultCd).terminal : false;
      if (terminal || attempts >= deps.maxAttempts) {
        await deps.store.markDead(row, { attempts, lastError, lastResultCd });
        await deps.notifyDead({
          id: row.id.toString(),
          deviceId: row.deviceId,
          branchId: row.branchId,
          endpoint: row.endpoint,
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          attempts,
          lastError,
        });
        result.dead += 1;
        continue;
      }

      await deps.store.markFailed(row, { attempts, nextTryAt: new Date(deps.now().getTime() + outboxBackoffMs(attempts)), lastError, lastResultCd });
      result.failed += 1;
      result.stoppedAt = { id: row.id.toString(), reason: 'FAILED' };
      return result;
    }
  }
}

/* ---------- Prisma-backed dependencies (used by the worker and the tests) ---------- */

const rowSelect = {
  id: true,
  deviceId: true,
  branchId: true,
  endpoint: true,
  payload: true,
  dependsOn: true,
  status: true,
  attempts: true,
  nextTryAt: true,
  sourceType: true,
  sourceId: true,
} as const;

export function createPrismaOutboxStore(db: PrismaClient): OutboxStore {
  return {
    async nextRows(deviceId, afterId, limit) {
      const rows = await db.outbox.findMany({
        where: { deviceId, status: { in: ['PENDING', 'FAILED'] }, ...(afterId != null ? { id: { gt: afterId } } : {}) },
        orderBy: { id: 'asc' },
        take: limit,
        select: rowSelect,
      });
      return rows.map((row) => ({ ...row, status: row.status as OutboxStatus }));
    },
    async statusOf(id) {
      const row = await db.outbox.findUnique({ where: { id }, select: { status: true } });
      return (row?.status as OutboxStatus | undefined) ?? null;
    },
    async markSent(row, result, at) {
      await db.$transaction(async (tx) => {
        await tx.outbox.update({
          where: { id: row.id },
          data: { status: 'SENT', attempts: { increment: 1 }, sentAt: at, nextTryAt: null, lastResultCd: result.resultCd, lastError: null },
        });
        await onSentHandlers.get(row.sourceType)?.(tx, row);
      });
    },
    async markFailed(row, update) {
      await db.outbox.update({ where: { id: row.id }, data: { status: 'FAILED', ...update } });
    },
    async markDead(row, update) {
      await db.$transaction(async (tx) => {
        await tx.outbox.update({ where: { id: row.id }, data: { status: 'DEAD', nextTryAt: null, ...update } });
        await onDeadHandlers.get(row.sourceType)?.(tx, row, { lastError: update.lastError, lastResultCd: update.lastResultCd });
      });
    },
  };
}

/**
 * Per-device advisory lock. pg_try_advisory_xact_lock is held by a transaction that does nothing else
 * (no rows touched, no row locks): row updates use the normal client and commit one by one, and the
 * VSDC calls run outside any business transaction (AGENTS.md §4). The lock ends with that transaction,
 * also if the worker dies.
 */
export function createAdvisoryLock(db: PrismaClient, timeoutMs = 15 * 60_000) {
  return async function withDeviceLock<T>(deviceId: string, fn: () => Promise<T>): Promise<T | null> {
    return db.$transaction(
      async (lockTx) => {
        const [row] = await lockTx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtextextended(${`outbox:${deviceId}`}, 0)) AS locked`;
        if (!row?.locked) return null;
        return fn();
      },
      { timeout: timeoutMs, maxWait: 10_000 },
    );
  };
}

/** Sends a row through the device's VSDC (tin / bhfId added by the client). */
export function createDeviceSender(db: PrismaClient, timeoutMs: number) {
  const clients = new Map<string, VsdcClient>();
  return async function send(row: OutboxJobRow): Promise<SendResult> {
    let client = clients.get(row.deviceId);
    if (!client) {
      const device = await db.device.findUniqueOrThrow({
        where: { id: row.deviceId },
        select: { vsdcBaseUrl: true, branch: { select: { bhfId: true, company: { select: { tin: true } } } } },
      });
      client = new VsdcClient({ baseUrl: device.vsdcBaseUrl, tin: requireTin(device.branch.company.tin), bhfId: device.branch.bhfId, timeoutMs, retries: 0 });
      clients.set(row.deviceId, client);
    }
    const payload = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload) ? (row.payload as Record<string, unknown>) : {};
    const response = await client.call(row.endpoint, payload);
    return { resultCd: response.resultCd, resultMsg: response.resultMsg };
  };
}

export type PrismaOutboxOptions = {
  timeoutMs: number;
  maxAttempts?: number;
  notifyDead: (event: OutboxDeadEvent) => Promise<void>;
  now?: () => Date;
};

export function createPrismaOutboxDeps(db: PrismaClient, options: PrismaOutboxOptions): OutboxDeps {
  return {
    store: createPrismaOutboxStore(db),
    send: createDeviceSender(db, options.timeoutMs),
    now: options.now ?? (() => new Date()),
    maxAttempts: options.maxAttempts ?? OUTBOX.defaultMaxAttempts,
    notifyDead: options.notifyDead,
    withDeviceLock: createAdvisoryLock(db),
  };
}

/** Devices that have a row due now (for the worker's tick). */
export async function devicesWithDueRows(db: PrismaClient, now = new Date()): Promise<string[]> {
  const rows = await db.outbox.findMany({
    where: { status: { in: ['PENDING', 'FAILED'] }, OR: [{ nextTryAt: null }, { nextTryAt: { lte: now } }] },
    distinct: ['deviceId'],
    select: { deviceId: true },
  });
  return rows.map((row) => row.deviceId);
}
