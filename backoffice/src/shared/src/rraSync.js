import { z } from 'zod';
/**
 * RRA master-data sync state (CMSR-25 / CMSR-26, AGENTS.md §5.9). Each kind keeps the `lastReqDt`
 * sent to the VSDC; it only moves forward after resultCd 000 or 001.
 */
export const SYNC_KINDS = ['codes', 'itemClasses'];
/** lastReqDt before the first sync: everything RRA has. */
export const INITIAL_LAST_REQ_DT = '20180101000000';
/* ---------- Item classifications (CMSR-26) ---------- */
export const ITEM_CLASS_SEARCH_LIMIT = { default: 20, max: 50 };
export const searchItemClassesQuerySchema = z.object({
    q: z.string().trim().max(100).optional().default(''),
    level: z.coerce.number().int().min(1).max(9).optional(),
    limit: z.coerce.number().int().min(1).max(ITEM_CLASS_SEARCH_LIMIT.max).optional().default(ITEM_CLASS_SEARCH_LIMIT.default),
});
/** itemClsCd: up to 10 digits (UNSPSC-based). */
export const itemClassCodeSchema = z.string().trim().regex(/^\d{1,10}$/, 'Item class codes are up to 10 digits');
/** BullMQ queues shared by the API (producer) and the worker. */
export const JOB_QUEUES = {
    rraSync: 'rra-sync',
    outbox: 'vsdc-outbox',
    /** Hourly per-company notices + branch list sync (CMSR-27). */
    rraCompanySync: 'rra-company-sync',
};
//# sourceMappingURL=rraSync.js.map