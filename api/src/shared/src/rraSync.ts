import { z } from 'zod';

/**
 * RRA master-data sync state (CMSR-25 / CMSR-26, AGENTS.md §5.9). Each kind keeps the `lastReqDt`
 * sent to the VSDC; it only moves forward after resultCd 000 or 001.
 */
export const SYNC_KINDS = ['codes', 'itemClasses'] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];

/** lastReqDt before the first sync: everything RRA has. */
export const INITIAL_LAST_REQ_DT = '20180101000000';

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

/* ---------- Item classifications (CMSR-26) ---------- */

export const ITEM_CLASS_SEARCH_LIMIT = { default: 20, max: 50 } as const;

export const searchItemClassesQuerySchema = z.object({
  q: z.string().trim().max(100).optional().default(''),
  level: z.coerce.number().int().min(1).max(9).optional(),
  limit: z.coerce.number().int().min(1).max(ITEM_CLASS_SEARCH_LIMIT.max).optional().default(ITEM_CLASS_SEARCH_LIMIT.default),
});
export type SearchItemClassesQuery = z.output<typeof searchItemClassesQuerySchema>;

/** itemClsCd: up to 10 digits (UNSPSC-based). */
export const itemClassCodeSchema = z.string().trim().regex(/^\d{1,10}$/, 'Item class codes are up to 10 digits');

export type ItemClassDto = {
  code: string;
  name: string;
  level: number;
  taxTyCd: string | null;
  majorTarget: boolean | null;
  active: boolean;
};

/** BullMQ queues shared by the API (producer) and the worker. */
export const JOB_QUEUES = {
  rraSync: 'rra-sync',
  outbox: 'vsdc-outbox',
  /** Hourly per-company notices + branch list sync (CMSR-27). */
  rraCompanySync: 'rra-company-sync',
} as const;

/** Job data of the rra-sync queue. Without deviceId the worker uses any initialized device. */
export type RraSyncJob = { kind: SyncKind; deviceId?: string; reason: 'schedule' | 'device-initialized' | 'manual' };

/**
 * Where a pull from RRA stands (purchases, imports): the request date RRA was last asked from (yyyyMMddHHmmss),
 * when the last successful pull ran, and what RRA answered last. lastSyncAt is null until a pull succeeded.
 */
export type RraPullStatusDto = {
  lastReqDt: string;
  lastSyncAt: string | null;
  lastResultCd: string | null;
  lastResultMsg: string | null;
};
