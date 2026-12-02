import type { SupplierDto, SupplierItemMapDto, SupplierListDto, UpdateSupplierInput } from '@cmsr/shared';
export type SuppliersFilter = {
    q?: string;
    active?: boolean;
    page?: number;
    pageSize?: number;
};
export declare function useSuppliers(query: SuppliersFilter): import("@tanstack/react-query").UseQueryResult<SupplierListDto, Error>;
export declare const useCreateSupplier: () => import("@tanstack/react-query").UseMutationResult<SupplierDto, Error, {
    name: string;
    phone?: unknown;
    email?: unknown;
    tin?: unknown;
    address?: unknown;
    paymentTermDays?: unknown;
}, unknown>;
export declare const useUpdateSupplier: () => import("@tanstack/react-query").UseMutationResult<SupplierDto, Error, {
    id: string;
    values: UpdateSupplierInput;
}, unknown>;
export declare const useSetSupplierActive: () => import("@tanstack/react-query").UseMutationResult<SupplierDto, Error, {
    id: string;
    active: boolean;
}, unknown>;
export declare function useSupplierItemMaps(supplierId: string): import("@tanstack/react-query").UseQueryResult<{
    data: SupplierItemMapDto[];
}, Error>;
export declare const useUpsertSupplierItemMap: (supplierId: string) => import("@tanstack/react-query").UseMutationResult<SupplierItemMapDto, Error, {
    supplierItemCd: string;
    itemId: string;
}, unknown>;
export declare const useDeleteSupplierItemMap: (supplierId: string) => import("@tanstack/react-query").UseMutationResult<void, Error, string, unknown>;
