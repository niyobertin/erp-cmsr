import { z } from 'zod';

/**
 * RRA notices inbox and branch list sync (CMSR-27, RRA #65, test T28). Both lists are requested with the
 * company's TIN, so their SyncState rows are per company: `notices:<companyId>`, `branches:<companyId>`.
 */
export const COMPANY_SYNC_KINDS = ['notices', 'branches'] as const;
export type CompanySyncKind = (typeof COMPANY_SYNC_KINDS)[number];
export const companySyncKey = (kind: CompanySyncKind, companyId: string) => `${kind}:${companyId}`;

/** Realtime: the worker / API publish on the Redis channel; the API relays to the company's socket room. */
export const NOTICES = {
  channel: 'notice.new',
  event: 'notice.new',
  companyRoom: (companyId: string) => `company:${companyId}`,
  /** Fallback poll of the unread count when the socket is down. */
  pollMs: 5 * 60_000,
} as const;

/** bhfSttsCd of an open branch (RRA code class 09 "Branch Status": 01 = Open). */
export const RRA_BRANCH_OPEN = '01';

export const listNoticesQuerySchema = z.object({
  unread: z.enum(['true', 'false']).optional().transform((value) => (value === undefined ? undefined : value === 'true')),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});
export type ListNoticesQuery = z.output<typeof listNoticesQuerySchema>;

export const noticeNoParamSchema = z.object({ noticeNo: z.coerce.number().int().min(0).max(2_147_483_647) });

export type NoticeDto = {
  noticeNo: number;
  title: string;
  content: string;
  detailUrl: string | null;
  registrarName: string | null;
  registeredAt: string;
  readAt: string | null;
};

export type NoticeListDto = { data: NoticeDto[]; page: number; pageSize: number; total: number; unread: number };

/** Socket payload of "notice.new". */
export type NoticeNewEvent = { companyId: string; noticeNo: number; title: string; registeredAt: string };

export type CompanySyncResultDto = {
  kind: CompanySyncKind;
  resultCd: string;
  message: string;
  /** Rows inserted or updated by this run. */
  upserted: number;
  /** Notices: new notices. Branches: branches RRA reported that did not exist locally. */
  created: number;
  /** Branches only: local branches that disagree with RRA after this run. */
  mismatches?: number;
  lastReqDt: string;
};

export type CompanySyncStateDto = {
  kind: CompanySyncKind;
  lastReqDt: string;
  lastSyncAt: string | null;
  lastResultCd: string | null;
  lastResultMsg: string | null;
};
