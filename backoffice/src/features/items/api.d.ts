import type { BomDto, ItemClassDto, ItemDto, ItemListDto, ItemResyncResultDto, RestoreItemsResultDto, ItemStockDto, ProductType, UpdateItemInput } from '@cmsr/shared';
export type ItemsFilter = {
    q?: string;
    type?: ProductType;
    active?: boolean;
    categoryId?: string;
    page?: number;
    pageSize?: number;
};
export declare function useItems(query: ItemsFilter): import("@tanstack/react-query").UseQueryResult<ItemListDto, Error>;
/** The class of an existing item, so the picker can show its name (exact code match). */
export declare function useItemClass(code: string | null): import("@tanstack/react-query").UseQueryResult<ItemClassDto | null, Error>;
/** Stock per branch the user is assigned to (ledger balances, CMSR-43). */
export declare function useItemStock(id: string): import("@tanstack/react-query").UseQueryResult<ItemStockDto[], Error>;
export declare const useCreateItem: () => import("@tanstack/react-query").UseMutationResult<ItemDto, Error, {
    name: string;
    itemTyCd: "FINISHED_PRODUCT" | "RAW_MATERIAL" | "SERVICE";
    originCountry: string;
    pkgUnitCd: string;
    qtyUnitCd: string;
    itemClsCd: string;
    taxTyCd: "B" | "A" | "C" | "D";
    defaultPrice: string | number;
    priceL1?: unknown;
    priceL2?: unknown;
    priceL3?: unknown;
    priceL4?: unknown;
    priceL5?: unknown;
    barcode?: unknown;
    batchNo?: unknown;
    safetyQty?: unknown;
    trackExpiry?: boolean | undefined;
    standardName?: unknown;
    categoryId?: unknown;
    costPrice?: unknown;
    insuranceApplicable?: boolean | undefined;
}, unknown>;
export declare const useUpdateItem: () => import("@tanstack/react-query").UseMutationResult<ItemDto, Error, {
    id: string;
    values: UpdateItemInput;
}, unknown>;
export declare const useSetItemActive: () => import("@tanstack/react-query").UseMutationResult<ItemDto, Error, {
    id: string;
    active: boolean;
}, unknown>;
export declare const useResyncItem: () => import("@tanstack/react-query").UseMutationResult<ItemDto, Error, string, unknown>;
export declare function useResyncFailedItems(): import("@tanstack/react-query").UseMutationResult<ItemResyncResultDto, Error, void, unknown>;
export declare function useRestoreItemsFromRra(): import("@tanstack/react-query").UseMutationResult<RestoreItemsResultDto, Error, void, unknown>;
export declare function useItemComponents(id: string): import("@tanstack/react-query").UseQueryResult<BomDto, Error>;
export declare function useReplaceComponents(id: string): import("@tanstack/react-query").UseMutationResult<BomDto, Error, {
    componentItemId: string;
    qty: string;
}[], unknown>;
