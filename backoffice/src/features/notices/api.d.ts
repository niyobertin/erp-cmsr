import { type CompanySyncResultDto, type CompanySyncStateDto, type NoticeDto, type NoticeListDto } from '@cmsr/shared';
/** Unread RRA notices for the bell. The socket invalidates it; this poll is the fallback. */
export declare function useUnreadNoticeCount(enabled?: boolean): import("@tanstack/react-query").UseQueryResult<number, Error>;
export declare function useNotices(filter?: {
    unread?: boolean;
    page?: number;
    pageSize?: number;
}): import("@tanstack/react-query").UseQueryResult<NoticeListDto, Error>;
export declare function useMarkNoticeRead(): import("@tanstack/react-query").UseMutationResult<NoticeDto, Error, number, unknown>;
export declare function useCompanySyncStates(enabled?: boolean): import("@tanstack/react-query").UseQueryResult<CompanySyncStateDto[], Error>;
/** "Sync now" for notices or the branch list (settings.manage). */
export declare function useCompanySync(): import("@tanstack/react-query").UseMutationResult<CompanySyncResultDto, Error, "notices" | "branches", unknown>;
