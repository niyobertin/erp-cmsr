import { z } from 'zod';
/**
 * Ordered VSDC outbox (CMSR-31, RRA #72/#73). Every VSDC write that is not a receipt is inserted in the
 * same DB transaction as the business change and sent by the worker per device, strictly by id.
 *  - PENDING: not sent yet
 *  - FAILED:  the last attempt failed; it is retried at nextTryAt
 *  - DEAD:    gave up (OUTBOX_MAX_ATTEMPTS reached, or resultCd 910–912); a manager must retry it
 *  - SENT:    the VSDC answered 000/001
 */
export declare const OUTBOX_STATUSES: readonly ["PENDING", "FAILED", "DEAD", "SENT"];
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];
export declare const OUTBOX: {
    readonly defaultMaxAttempts: 20;
    /** Delay after the 1st, 2nd, … failed attempt; the last value repeats (hourly). */
    readonly backoffMs: readonly number[];
    /** Redis channel the worker publishes dead rows on; the API relays it as the socket event below. */
    readonly deadChannel: "outbox.dead";
    readonly deadEvent: "outbox.dead";
    /** socket.io room of the managers (settings.manage or reports.all) of a branch. */
    readonly managersRoom: (branchId: string) => string;
};
/** Delay before the next try after `attempts` failed attempts (1-based). */
export declare function outboxBackoffMs(attempts: number): number;
export declare const listOutboxQuerySchema: z.ZodObject<{
    status: z.ZodOptional<z.ZodEnum<["PENDING", "FAILED", "DEAD", "SENT"]>>;
    sourceType: z.ZodOptional<z.ZodString>;
    page: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
    pageSize: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    status?: "PENDING" | "FAILED" | "DEAD" | "SENT" | undefined;
    sourceType?: string | undefined;
}, {
    page?: number | undefined;
    status?: "PENDING" | "FAILED" | "DEAD" | "SENT" | undefined;
    pageSize?: number | undefined;
    sourceType?: string | undefined;
}>;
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
export type OutboxListDto = {
    data: OutboxRowDto[];
    page: number;
    pageSize: number;
    total: number;
    counts: OutboxCountsDto;
};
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
