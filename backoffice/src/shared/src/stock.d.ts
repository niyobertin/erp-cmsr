import { z } from 'zod';
/**
 * Stock ledger (CMSR-43) and adjustments / processing (CMSR-44), shared by the API and the back office.
 * Every stock change is a StockMovement posted by StockLedgerService and reported to RRA through the
 * outbox: /stock/saveStockItems first, then /stockMaster/saveStockMaster per item (AGENTS §5.8).
 */
/** Who reads balances and movements (Inventory pages): stock, purchase and sales staff, reports, Auditor. */
export declare const STOCK_READ_PERMISSIONS: readonly ["items.manage", "stock.adjust", "stock.transfer", "purchases.manage", "imports.manage", "reports.all", "audit.view"];
/** Adjustments, discarding and processing. */
export declare const STOCK_ADJUST_PERMISSIONS: readonly ["stock.adjust"];
export declare const STOCK_SOURCE_TYPES: readonly ["SALE", "REFUND", "PURCHASE", "IMPORT", "ADJUSTMENT", "TRANSFER", "COUNT", "PROCESSING"];
export type StockSourceType = (typeof STOCK_SOURCE_TYPES)[number];
export declare const STOCK_SOURCE_LABELS: Record<StockSourceType, string>;
export declare const STOCK_REGISTRATION_TYPES: readonly ["A", "M"];
export type StockRegistrationType = (typeof STOCK_REGISTRATION_TYPES)[number];
export type StockDirection = 'IN' | 'OUT';
/**
 * Direction of a stock in/out type (code class 12): 01–06 are incoming, 11–16 outgoing. Whether the
 * code is active is checked against the synced RRA list (CodesService.assertValid); null = neither range.
 */
export declare function stockDirection(sarTyCd: string): StockDirection | null;
/** sarTyCd values a stock keeper may post by hand (CMSR-44): 06 incoming adjustment, 16 outgoing adjustment, 15 discarding. */
export declare const ADJUSTMENT_SAR_TYPES: readonly ["06", "16", "15"];
export type AdjustmentSarType = (typeof ADJUSTMENT_SAR_TYPES)[number];
/** Processing (production from the BOM): components go out as 14, the finished item comes in as 05. */
export declare const PROCESSING_OUT_SAR_TYPE = "14";
export declare const PROCESSING_IN_SAR_TYPE = "05";
/**
 * Words shown for the stock in/out types this ERP posts by hand (adjustments, discarding, processing),
 * so stock keepers read "Outgoing – Adjustment" instead of the bare code. Other class 12 codes use
 * the name from the synced RRA list.
 */
export declare const STOCK_TYPE_LABELS: Readonly<Record<string, string>>;
/** Minimum reason length for adjustments (audited). */
export declare const ADJUSTMENT_REASON_MIN = 5;
/** A positive quantity with at most 3 decimals, kept as a string (no floats). */
export declare const stockQtySchema: z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodEffects<z.ZodString, string, string>>;
export declare const listStockBalancesQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
    warehouseId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    q: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    lowOnly: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean, "true" | "false" | undefined>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    lowOnly: boolean;
    q?: string | undefined;
    warehouseId?: string | undefined;
}, {
    page?: number | undefined;
    pageSize?: number | undefined;
    q?: unknown;
    warehouseId?: unknown;
    lowOnly?: "true" | "false" | undefined;
}>;
export type ListStockBalancesQuery = z.output<typeof listStockBalancesQuerySchema>;
export declare const listStockMovementsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
    itemId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    sarTyCd: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    sourceType: z.ZodEffects<z.ZodOptional<z.ZodEnum<["SALE", "REFUND", "PURCHASE", "IMPORT", "ADJUSTMENT", "TRANSFER", "COUNT", "PROCESSING"]>>, "SALE" | "PURCHASE" | "REFUND" | "IMPORT" | "ADJUSTMENT" | "TRANSFER" | "COUNT" | "PROCESSING" | undefined, unknown>;
    from: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    to: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    from?: string | undefined;
    to?: string | undefined;
    sourceType?: "SALE" | "PURCHASE" | "REFUND" | "IMPORT" | "ADJUSTMENT" | "TRANSFER" | "COUNT" | "PROCESSING" | undefined;
    itemId?: string | undefined;
    sarTyCd?: string | undefined;
}, {
    page?: number | undefined;
    from?: unknown;
    to?: unknown;
    pageSize?: number | undefined;
    sourceType?: unknown;
    itemId?: unknown;
    sarTyCd?: unknown;
}>;
export type ListStockMovementsQuery = z.output<typeof listStockMovementsQuerySchema>;
export declare const listStockAdjustmentsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
    type: z.ZodEffects<z.ZodOptional<z.ZodEnum<["06", "16", "15"]>>, "06" | "15" | "16" | undefined, unknown>;
    from: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    to: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    from?: string | undefined;
    to?: string | undefined;
    type?: "06" | "15" | "16" | undefined;
}, {
    page?: number | undefined;
    from?: unknown;
    to?: unknown;
    type?: unknown;
    pageSize?: number | undefined;
}>;
export type ListStockAdjustmentsQuery = z.output<typeof listStockAdjustmentsQuerySchema>;
export declare const adjustmentLineSchema: z.ZodObject<{
    itemId: z.ZodString;
    qty: z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodEffects<z.ZodString, string, string>>;
}, "strict", z.ZodTypeAny, {
    qty: string;
    itemId: string;
}, {
    qty: string | number;
    itemId: string;
}>;
/** POST /stock/adjustments. warehouseId defaults to the branch's default warehouse. */
export declare const createStockAdjustmentSchema: z.ZodObject<{
    warehouseId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    sarTyCd: z.ZodEnum<["06", "16", "15"]>;
    reason: z.ZodString;
    lines: z.ZodEffects<z.ZodArray<z.ZodObject<{
        itemId: z.ZodString;
        qty: z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodEffects<z.ZodString, string, string>>;
    }, "strict", z.ZodTypeAny, {
        qty: string;
        itemId: string;
    }, {
        qty: string | number;
        itemId: string;
    }>, "many">, {
        qty: string;
        itemId: string;
    }[], {
        qty: string | number;
        itemId: string;
    }[]>;
}, "strict", z.ZodTypeAny, {
    reason: string;
    sarTyCd: "06" | "15" | "16";
    lines: {
        qty: string;
        itemId: string;
    }[];
    warehouseId?: string | undefined;
}, {
    reason: string;
    sarTyCd: "06" | "15" | "16";
    lines: {
        qty: string | number;
        itemId: string;
    }[];
    warehouseId?: unknown;
}>;
export type CreateStockAdjustmentInput = z.input<typeof createStockAdjustmentSchema>;
export type CreateStockAdjustment = z.output<typeof createStockAdjustmentSchema>;
/** POST /stock/processing: produce `qty` units of a finished item from its bill of materials. */
export declare const createStockProcessingSchema: z.ZodObject<{
    parentItemId: z.ZodString;
    qty: z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodEffects<z.ZodString, string, string>>;
    warehouseId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    reason: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strict", z.ZodTypeAny, {
    qty: string;
    parentItemId: string;
    reason?: string | undefined;
    warehouseId?: string | undefined;
}, {
    qty: string | number;
    parentItemId: string;
    reason?: unknown;
    warehouseId?: unknown;
}>;
export type CreateStockProcessingInput = z.input<typeof createStockProcessingSchema>;
export type CreateStockProcessing = z.output<typeof createStockProcessingSchema>;
export type WarehouseDto = {
    id: string;
    branchId: string;
    name: string;
    isDefault: boolean;
    active: boolean;
};
export type StockBalanceDto = {
    itemId: string;
    itemCd: string;
    name: string;
    qtyUnitCd: string;
    pkgUnitCd: string;
    warehouseId: string;
    warehouseName: string;
    /** 3 decimals; may be negative only after a movement posted with allowNegative. */
    qty: string;
    safetyQty: string | null;
    /** qty ≤ safetyQty (items with a safety quantity only). */
    low: boolean;
    avgCost: string;
};
export type StockBalanceListDto = {
    data: StockBalanceDto[];
    page: number;
    pageSize: number;
    total: number;
};
export type StockSyncStatus = 'PENDING' | 'SENT' | 'FAILED';
export type StockMovementDto = {
    id: string;
    sarNo: number;
    orgSarNo: number;
    sarTyCd: string;
    direction: StockDirection;
    registrationType: StockRegistrationType;
    occurredAt: string;
    sourceType: StockSourceType;
    sourceId: string | null;
    warehouseId: string;
    warehouseName: string;
    custTin: string | null;
    custNm: string | null;
    totTaxblAmt: string;
    totTaxAmt: string;
    totAmt: string;
    remark: string | null;
    syncStatus: StockSyncStatus;
    syncError: string | null;
    lineCount: number;
    createdAt: string;
};
export type StockMovementListDto = {
    data: StockMovementDto[];
    page: number;
    pageSize: number;
    total: number;
};
export type StockMovementLineDto = {
    itemSeq: number;
    itemId: string;
    itemCd: string;
    name: string;
    qtyUnitCd: string;
    qty: string;
    unitPrice: string;
    taxTyCd: string;
    taxableAmt: string;
    taxAmt: string;
    totalAmt: string;
    batchId: string | null;
    expiryDate: string | null;
    balanceAfter: string;
};
/** The movement's VSDC messages, in sending order (saveStockItems, then saveStockMaster per item). */
export type StockMovementOutboxDto = {
    id: string;
    endpoint: string;
    status: string;
    dependsOn: string | null;
    lastResultCd: string | null;
    lastError: string | null;
    sentAt: string | null;
};
export type StockMovementDetailDto = StockMovementDto & {
    lines: StockMovementLineDto[];
    outbox: StockMovementOutboxDto[];
    adjustmentReason: string | null;
};
export type StockAdjustmentDto = {
    id: string;
    sarTyCd: AdjustmentSarType;
    reason: string;
    warehouseId: string;
    warehouseName: string;
    movementId: string;
    sarNo: number;
    totAmt: string;
    syncStatus: StockSyncStatus;
    createdById: string;
    createdByName: string | null;
    createdAt: string;
    lines: {
        itemId: string;
        itemCd: string;
        name: string;
        qty: string;
        balanceAfter: string;
    }[];
};
export type StockAdjustmentListDto = {
    data: StockAdjustmentDto[];
    page: number;
    pageSize: number;
    total: number;
};
export type StockProcessingResultDto = {
    processingId: string;
    /** BOM unit cost of the finished item (Σ component qty × cost), 2 decimals. */
    unitCost: string;
    consumed: StockMovementDetailDto;
    produced: StockMovementDetailDto;
};
