import { z } from 'zod';
/**
 * RRA master-data sync state (CMSR-25 / CMSR-26, AGENTS.md §5.9). Each kind keeps the `lastReqDt`
 * sent to the VSDC; it only moves forward after resultCd 000 or 001.
 */
export declare const SYNC_KINDS: readonly ["codes", "itemClasses"];
export type SyncKind = (typeof SYNC_KINDS)[number];
/** lastReqDt before the first sync: everything RRA has. */
export declare const INITIAL_LAST_REQ_DT = "20180101000000";
export type SyncStateDto = {
    kind: SyncKind;
    lastReqDt: string;
    lastSyncAt: string | null;
    lastResultCd: string | null;
    lastResultMsg: string | null;
};
export type SyncResultDto = {
    kind: SyncKind;
    resultCd: string;
    /** Plain-language VSDC result (describeVsdcResult). */
    message: string;
    /** Rows inserted or updated by this run. */
    upserted: number;
    /** Tax types updated from class 04 (codes sync only). */
    taxRatesUpdated?: number;
    lastReqDt: string;
};
export declare const ITEM_CLASS_SEARCH_LIMIT: {
    readonly default: 20;
    readonly max: 50;
};
export declare const searchItemClassesQuerySchema: z.ZodObject<{
    q: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    level: z.ZodOptional<z.ZodNumber>;
    limit: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    q: string;
    limit: number;
    level?: number | undefined;
}, {
    q?: string | undefined;
    level?: number | undefined;
    limit?: number | undefined;
}>;
export type SearchItemClassesQuery = z.output<typeof searchItemClassesQuerySchema>;
/** itemClsCd: up to 10 digits (UNSPSC-based). */
export declare const itemClassCodeSchema: z.ZodString;
export type ItemClassDto = {
    code: string;
    name: string;
    level: number;
    taxTyCd: string | null;
    majorTarget: boolean | null;
    active: boolean;
};
/** BullMQ queues shared by the API (producer) and the worker. */
export declare const JOB_QUEUES: {
    readonly rraSync: "rra-sync";
    readonly outbox: "vsdc-outbox";
    /** Hourly per-company notices + branch list sync (CMSR-27). */
    readonly rraCompanySync: "rra-company-sync";
};
/** Job data of the rra-sync queue. Without deviceId the worker uses any initialized device. */
export type RraSyncJob = {
    kind: SyncKind;
    deviceId?: string;
    reason: 'schedule' | 'device-initialized' | 'manual';
};
