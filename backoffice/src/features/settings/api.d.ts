import type { SettingKey, SettingsDto, TaxRateDto, VersionDto } from '@cmsr/shared';
export declare function useSettings(): import("@tanstack/react-query").UseQueryResult<SettingsDto, Error>;
export declare function useUpdateSetting(): import("@tanstack/react-query").UseMutationResult<{
    key: SettingKey;
    value: unknown;
}, Error, {
    key: SettingKey;
    value: unknown;
    reason: string;
}, unknown>;
export declare function useTaxRates(): import("@tanstack/react-query").UseQueryResult<TaxRateDto[], Error>;
export declare function useVersion(): import("@tanstack/react-query").UseQueryResult<VersionDto, Error>;
