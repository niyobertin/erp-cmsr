import { z } from 'zod';
/**
 * RRA notices inbox and branch list sync (CMSR-27, RRA #65, test T28). Both lists are requested with the
 * company's TIN, so their SyncState rows are per company: `notices:<companyId>`, `branches:<companyId>`.
 */
export const COMPANY_SYNC_KINDS = ['notices', 'branches'];
export const companySyncKey = (kind, companyId) => `${kind}:${companyId}`;
/** Realtime: the worker / API publish on the Redis channel; the API relays to the company's socket room. */
export const NOTICES = {
    channel: 'notice.new',
    event: 'notice.new',
    companyRoom: (companyId) => `company:${companyId}`,
    /** Fallback poll of the unread count when the socket is down. */
    pollMs: 5 * 60_000,
};
/** bhfSttsCd of an open branch (RRA code class 09 "Branch Status": 01 = Open). */
export const RRA_BRANCH_OPEN = '01';
export const listNoticesQuerySchema = z.object({
    unread: z.enum(['true', 'false']).optional().transform((value) => (value === undefined ? undefined : value === 'true')),
    page: z.coerce.number().int().min(1).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});
export const noticeNoParamSchema = z.object({ noticeNo: z.coerce.number().int().min(0).max(2_147_483_647) });
//# sourceMappingURL=notices.js.map