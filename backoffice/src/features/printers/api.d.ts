import type { PrinterDto } from '@cmsr/shared';
/** Receipt printers of the active branch (CMSR-61); the default printer comes first. */
export declare function usePrinters(includeInactive?: boolean): import("@tanstack/react-query").UseQueryResult<PrinterDto[], Error>;
export declare const useCreatePrinter: () => import("@tanstack/react-query").UseMutationResult<PrinterDto, Error, {
    name: string;
    host: string;
    width?: 80 | 58 | undefined;
    port?: number | undefined;
    isDefault?: boolean | undefined;
}, unknown>;
export declare const useUpdatePrinter: () => import("@tanstack/react-query").UseMutationResult<PrinterDto, Error, {
    id: string;
} & {
    width?: 80 | 58 | undefined;
    name?: string | undefined;
    port?: number | undefined;
    active?: boolean | undefined;
    host?: string | undefined;
    isDefault?: boolean | undefined;
}, unknown>;
export declare const useSetPrinterActive: () => import("@tanstack/react-query").UseMutationResult<PrinterDto, Error, {
    id: string;
    active: boolean;
}, unknown>;
/** Sends a short test slip, so an address can be checked before the first sale. */
export declare function useTestPrinter(): import("@tanstack/react-query").UseMutationResult<{
    sent: true;
    bytes: number;
}, Error, string, unknown>;
