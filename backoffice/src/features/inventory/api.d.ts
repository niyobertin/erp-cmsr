import type { BomDto, ItemListDto, StockAdjustmentDto, StockAdjustmentListDto, StockBalanceListDto, StockMovementDetailDto, StockMovementListDto, StockProcessingResultDto, WarehouseDto } from '@cmsr/shared';
/** Query string without empty values. */
export declare function toQueryString(query: Record<string, string | number | boolean | undefined>): string;
export type BalancesFilter = {
    warehouseId?: string;
    q?: string;
    lowOnly?: boolean;
    page?: number;
    pageSize?: number;
};
export type MovementsFilter = {
    itemId?: string;
    sarTyCd?: string;
    sourceType?: string;
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
};
export type AdjustmentsFilter = {
    type?: string;
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
};
export declare const fetchBalances: (query: BalancesFilter) => Promise<StockBalanceListDto>;
export declare function useWarehouses(): import("@tanstack/react-query").UseQueryResult<WarehouseDto[], Error>;
export declare function useStockBalances(query: BalancesFilter, enabled?: boolean): import("@tanstack/react-query").UseQueryResult<StockBalanceListDto, Error>;
/** Current balance of one item in one warehouse (0 when it never moved). */
export declare function useItemBalance(item: {
    id: string;
    itemCd: string;
} | null, warehouseId: string | undefined): import("@tanstack/react-query").UseQueryResult<import("@cmsr/shared").StockBalanceDto | null, Error>;
export declare function useStockMovements(query: MovementsFilter): import("@tanstack/react-query").UseQueryResult<StockMovementListDto, Error>;
export declare function useStockMovement(id: string | null): import("@tanstack/react-query").UseQueryResult<StockMovementDetailDto, Error>;
export declare function useStockAdjustments(query: AdjustmentsFilter): import("@tanstack/react-query").UseQueryResult<StockAdjustmentListDto, Error>;
/** Items for the pickers (active, any type; the caller filters services out). */
export declare function useItemSearch(q: string): import("@tanstack/react-query").UseQueryResult<ItemListDto, Error>;
export declare function useCreateAdjustment(): import("@tanstack/react-query").UseMutationResult<StockAdjustmentDto, Error, {
    reason: string;
    sarTyCd: "06" | "15" | "16";
    lines: {
        qty: string | number;
        itemId: string;
    }[];
    warehouseId?: unknown;
}, unknown>;
export declare function useCreateProcessing(): import("@tanstack/react-query").UseMutationResult<StockProcessingResultDto, Error, {
    qty: string | number;
    parentItemId: string;
    reason?: unknown;
    warehouseId?: unknown;
}, unknown>;
/** Bill of materials of the item to produce (GET /items/:id/components). */
export declare function useBom(itemId: string | null): import("@tanstack/react-query").UseQueryResult<BomDto, Error>;
