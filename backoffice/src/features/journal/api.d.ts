import type { JournalDeviceDto, JournalEntryDetailDto, JournalLabel, JournalListDto, JournalVerifyDto } from '@cmsr/shared';
export type JournalFilter = {
    deviceId?: string;
    from?: string;
    to?: string;
    label?: JournalLabel;
    page?: number;
    pageSize?: number;
};
export declare const useJournal: (filter: JournalFilter) => import("@tanstack/react-query").UseQueryResult<JournalListDto, Error>;
export declare const useJournalEntry: (id: string | null) => import("@tanstack/react-query").UseQueryResult<JournalEntryDetailDto, Error>;
export declare const useJournalDevices: () => import("@tanstack/react-query").UseQueryResult<{
    data: JournalDeviceDto[];
}, Error>;
export declare const useVerifyJournal: () => import("@tanstack/react-query").UseMutationResult<JournalVerifyDto, Error, string, unknown>;
/** Downloads the zip export (audited by the API) with the session token. */
export declare const downloadJournalZip: (filter: {
    deviceId?: string;
    from?: string;
    to?: string;
}) => Promise<void>;
