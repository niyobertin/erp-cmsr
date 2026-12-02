import type { ItemClassDto, OutboxListDto, OutboxRowDto, OutboxStatus, RraCodeDto, SyncResultDto, SyncStateDto } from '@cmsr/shared';
export type CodeClassRow = {
    cls: string;
    name: string;
    description: string | null;
    active: boolean;
    codeCount: number;
};
/** Codes of one RRA class. The API allows 10 minutes of caching; keep them as fresh in memory. */
export declare function useRraCodes(cls: string, includeInactive?: boolean): import("@tanstack/react-query").UseQueryResult<RraCodeDto[], Error>;
export declare function useCodeClasses(): import("@tanstack/react-query").UseQueryResult<CodeClassRow[], Error>;
export declare function useSyncStates(): import("@tanstack/react-query").UseQueryResult<SyncStateDto[], Error>;
export declare function useSyncNow(): import("@tanstack/react-query").UseMutationResult<SyncResultDto, Error, "codes" | "itemClasses", unknown>;
export declare function useItemClassSearch(q: string, level?: number, limit?: number): import("@tanstack/react-query").UseQueryResult<ItemClassDto[], Error>;
export declare function useOutbox(status: OutboxStatus, page: number, pageSize?: number): import("@tanstack/react-query").UseQueryResult<OutboxListDto, Error>;
/** Counts for the sidebar badge (one small request, refreshed every 30 s and on "outbox.dead"). */
export declare function useOutboxCounts(enabled: boolean): import("@tanstack/react-query").UseQueryResult<import("@cmsr/shared").OutboxCountsDto, Error>;
export declare function useRetryOutbox(): import("@tanstack/react-query").UseMutationResult<OutboxRowDto, Error, string, unknown>;
