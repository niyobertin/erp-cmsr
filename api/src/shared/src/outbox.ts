import { z } from 'zod';

/**
 * Ordered VSDC outbox (CMSR-31, RRA #72/#73). Every VSDC write that is not a receipt is inserted in the
 * same DB transaction as the business change and sent by the worker per device, strictly by id.
 *  - PENDING: not sent yet
 *  - FAILED:  the last attempt failed; it is retried at nextTryAt
 *  - DEAD:    gave up (OUTBOX_MAX_ATTEMPTS reached, or resultCd 910–912); a manager must retry it
 *  - SENT:    the VSDC answered 000/001
 */
export const OUTBOX_STATUSES = ['PENDING', 'FAILED', 'DEAD', 'SENT'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const OUTBOX = {
  defaultMaxAttempts: 20,
  /** Delay after the 1st, 2nd, … failed attempt; the last value repeats (hourly). */
  backoffMs: [10_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000] as readonly number[],
  /** Redis channel the worker publishes dead rows on; the API relays it as the socket event below. */
  deadChannel: 'outbox.dead',
  deadEvent: 'outbox.dead',
  /** socket.io room of the managers (settings.manage or reports.all) of a branch. */
  managersRoom: (branchId: string) => `branch:${branchId}:managers`,
} as const;

/** Delay before the next try after `attempts` failed attempts (1-based). */
export function outboxBackoffMs(attempts: number): number {
  const schedule = OUTBOX.backoffMs;
  const index = Math.min(Math.max(attempts, 1), schedule.length) - 1;
  return schedule[index]!;
}

export const listOutboxQuerySchema = z.object({
  status: z.enum(OUTBOX_STATUSES).optional(),
  sourceType: z.string().trim().min(1).max(50).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});
export type ListOutboxQuery = z.output<typeof listOutboxQuerySchema>;

export type OutboxRowDto = {
  /** BigInt id as a string. */
  id: string;
  deviceId: string;
  branchId: string;
  endpoint: string;
  payload: unknown;
  dependsOn: string | null;
  status: OutboxStatus;
  attempts: number;
  lastError: string | null;
  lastResultCd: string | null;
  nextTryAt: string | null;
  sourceType: string;
  sourceId: string;
  createdAt: string;
  sentAt: string | null;
};

export type OutboxCountsDto = Record<OutboxStatus, number>;

export type OutboxListDto = { data: OutboxRowDto[]; page: number; pageSize: number; total: number; counts: OutboxCountsDto };

/** Socket payload of "outbox.dead". */
export type OutboxDeadEvent = {
  id: string;
  deviceId: string;
  branchId: string;
  endpoint: string;
  sourceType: string;
  sourceId: string;
  attempts: number;
  lastError: string | null;
};
