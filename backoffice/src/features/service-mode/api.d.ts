import type { ServiceModeStatusDto, TinResetResultDto } from '@cmsr/shared';
/** Service mode (CMSR-21): whether it is on, the current TIN and the text to type. */
export declare function useServiceStatus(enabled?: boolean): import("@tanstack/react-query").UseQueryResult<ServiceModeStatusDto, Error>;
export declare function useTinReset(): import("@tanstack/react-query").UseMutationResult<TinResetResultDto, Error, {
    newTin: string;
    confirmText: string;
}, unknown>;
