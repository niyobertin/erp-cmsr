import { z } from 'zod';
/**
 * RRA notices inbox and branch list sync (CMSR-27, RRA #65, test T28). Both lists are requested with the
 * company's TIN, so their SyncState rows are per company: `notices:<companyId>`, `branches:<companyId>`.
 */
export declare const COMPANY_SYNC_KINDS: readonly ["notices", "branches"];
export type CompanySyncKind = (typeof COMPANY_SYNC_KINDS)[number];
export declare const companySyncKey: (kind: CompanySyncKind, companyId: string) => string;
/** Realtime: the worker / API publish on the Redis channel; the API relays to the company's socket room. */
export declare const NOTICES: {
    readonly channel: "notice.new";
    readonly event: "notice.new";
    readonly companyRoom: (companyId: string) => string;
    /** Fallback poll of the unread count when the socket is down. */
    readonly pollMs: number;
};
/** bhfSttsCd of an open branch (RRA code class 09 "Branch Status": 01 = Open). */
export declare const RRA_BRANCH_OPEN = "01";
export declare const listNoticesQuerySchema: z.ZodObject<{
    unread: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean | undefined, "true" | "false" | undefined>;
    page: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
    pageSize: z.ZodDefault<z.ZodOptional<z.ZodNumber>>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    unread?: boolean | undefined;
}, {
    page?: number | undefined;
    pageSize?: number | undefined;
    unread?: "true" | "false" | undefined;
}>;
export type ListNoticesQuery = z.output<typeof listNoticesQuerySchema>;
export declare const noticeNoParamSchema: z.ZodObject<{
    noticeNo: z.ZodNumber;
}, "strip", z.ZodTypeAny, {
    noticeNo: number;
}, {
    noticeNo: number;
}>;
export type NoticeDto = {
    noticeNo: number;
    title: string;
    content: string;
    detailUrl: string | null;
    registrarName: string | null;
    registeredAt: string;
    readAt: string | null;
};
export type NoticeListDto = {
    data: NoticeDto[];
    page: number;
    pageSize: number;
    total: number;
    unread: number;
};
/** Socket payload of "notice.new". */
export type NoticeNewEvent = {
    companyId: string;
    noticeNo: number;
    title: string;
    registeredAt: string;
};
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
