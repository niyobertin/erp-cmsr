import { z } from 'zod';
/**
 * Item catalogue (CMSR-34), shared by the API and the back office. RRA fields (item class, origin,
 * packaging unit, quantity unit, tax type) are checked against the synced RRA lists on the server
 * (CodesService.assertValid / item classes validate); this schema checks only their shape.
 */
/** items.manage writes the catalogue. */
export declare const ITEM_MANAGE_PERMISSIONS: readonly ["items.manage"];
/**
 * Who reads the catalogue (GET /items, Catalogue > Items): everyone who sells, buys or moves items,
 * reports, and the read-only Auditor (AGENTS §4).
 */
export declare const ITEM_READ_PERMISSIONS: readonly ["items.manage", "sales.create", "purchases.manage", "imports.manage", "stock.adjust", "stock.transfer", "reports.all", "audit.view"];
export declare const PRODUCT_TYPES: readonly ["RAW_MATERIAL", "FINISHED_PRODUCT", "SERVICE"];
export type ProductType = (typeof PRODUCT_TYPES)[number];
/** RRA itemTyCd (code class 24) for each product type: the digit in the itemCd. */
export declare const PRODUCT_TYPE_DIGIT: Record<ProductType, '1' | '2' | '3'>;
export declare const PRODUCT_TYPE_LABELS: Record<ProductType, string>;
export declare const ITEM_SYNC_STATUSES: readonly ["PENDING", "SENT", "FAILED"];
export type ItemSyncStatus = (typeof ITEM_SYNC_STATUSES)[number];
/** RRA tax types (code class 04). Rates come from RRA; only the letters are fixed by the spec. */
export declare const ITEM_TAX_TYPES: readonly ["A", "B", "C", "D"];
export type ItemTaxType = (typeof ITEM_TAX_TYPES)[number];
/** Number of digits of the sequence at the end of an itemCd. */
export declare const ITEM_CODE_SEQUENCE_DIGITS = 7;
/** Price levels L1–L5 (price groups use them from step 19). */
export declare const PRICE_LEVELS: readonly ["priceL1", "priceL2", "priceL3", "priceL4", "priceL5"];
export type PriceLevelField = (typeof PRICE_LEVELS)[number];
/**
 * Fields that make up the itemCd or that RRA keys the item on. They cannot change once the item was
 * sent to RRA or used in a document (409 ITEM_LOCKED).
 */
export declare const ITEM_LOCKED_FIELDS: readonly ["itemTyCd", "originCountry", "pkgUnitCd", "qtyUnitCd"];
/**
 * itemCd prefix (spec 4.17): origin country (2) + product type digit (1) + packaging unit (2) +
 * quantity unit (1–3). Example: RW + 2 + NT + U = "RW2NTU".
 */
export declare function itemCodePrefix(input: {
    originCountry: string;
    itemTyCd: ProductType;
    pkgUnitCd: string;
    qtyUnitCd: string;
}): string;
/** The full itemCd: prefix + 7-digit sequence, e.g. RW2NTU0000001. */
export declare function formatItemCode(prefix: string, sequence: number): string;
/** Fields that only make sense for goods held in stock; a service never has them. */
export declare const SERVICE_EXCLUDED_FIELDS: readonly ["barcode", "batchNo", "safetyQty", "trackExpiry"];
/** POST /items. itemCd is never sent: the server generates it. */
export declare const createItemSchema: z.ZodEffects<z.ZodObject<{
    itemClsCd: z.ZodString;
    itemTyCd: z.ZodEnum<["RAW_MATERIAL", "FINISHED_PRODUCT", "SERVICE"]>;
    name: z.ZodString;
    standardName: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    categoryId: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    originCountry: z.ZodString;
    pkgUnitCd: z.ZodString;
    qtyUnitCd: z.ZodString;
    taxTyCd: z.ZodEnum<["A", "B", "C", "D"]>;
    barcode: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    batchNo: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    defaultPrice: z.ZodEffects<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>, string, string | number>;
    priceL1: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL2: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL3: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL4: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL5: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    costPrice: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    safetyQty: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    trackExpiry: z.ZodDefault<z.ZodBoolean>;
    insuranceApplicable: z.ZodDefault<z.ZodBoolean>;
}, "strict", z.ZodTypeAny, {
    name: string;
    itemTyCd: "FINISHED_PRODUCT" | "RAW_MATERIAL" | "SERVICE";
    originCountry: string;
    pkgUnitCd: string;
    qtyUnitCd: string;
    trackExpiry: boolean;
    itemClsCd: string;
    taxTyCd: "B" | "A" | "C" | "D";
    defaultPrice: string;
    insuranceApplicable: boolean;
    priceL1?: string | null | undefined;
    priceL2?: string | null | undefined;
    priceL3?: string | null | undefined;
    priceL4?: string | null | undefined;
    priceL5?: string | null | undefined;
    barcode?: string | null | undefined;
    batchNo?: string | null | undefined;
    safetyQty?: string | null | undefined;
    standardName?: string | null | undefined;
    categoryId?: string | null | undefined;
    costPrice?: string | null | undefined;
}, {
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
}>, {
    name: string;
    itemTyCd: "FINISHED_PRODUCT" | "RAW_MATERIAL" | "SERVICE";
    originCountry: string;
    pkgUnitCd: string;
    qtyUnitCd: string;
    trackExpiry: boolean;
    itemClsCd: string;
    taxTyCd: "B" | "A" | "C" | "D";
    defaultPrice: string;
    insuranceApplicable: boolean;
    priceL1?: string | null | undefined;
    priceL2?: string | null | undefined;
    priceL3?: string | null | undefined;
    priceL4?: string | null | undefined;
    priceL5?: string | null | undefined;
    barcode?: string | null | undefined;
    batchNo?: string | null | undefined;
    safetyQty?: string | null | undefined;
    standardName?: string | null | undefined;
    categoryId?: string | null | undefined;
    costPrice?: string | null | undefined;
}, {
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
}>;
export type CreateItemInput = z.input<typeof createItemSchema>;
export type CreateItem = z.output<typeof createItemSchema>;
/**
 * PUT /items/:id: the full item. itemCd is read-only (a different value answers 409 ITEM_CODE_READ_ONLY);
 * ITEM_LOCKED_FIELDS must keep their values once the item is locked (409 ITEM_LOCKED).
 */
export declare const updateItemSchema: z.ZodEffects<z.ZodObject<{
    /** Optional echo of the current itemCd (forms send the whole item); any other value answers 409. */
    itemCd: z.ZodOptional<z.ZodString>;
    itemClsCd: z.ZodString;
    itemTyCd: z.ZodEnum<["RAW_MATERIAL", "FINISHED_PRODUCT", "SERVICE"]>;
    name: z.ZodString;
    standardName: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    categoryId: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    originCountry: z.ZodString;
    pkgUnitCd: z.ZodString;
    qtyUnitCd: z.ZodString;
    taxTyCd: z.ZodEnum<["A", "B", "C", "D"]>;
    barcode: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    batchNo: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodString>>, string | null | undefined, unknown>;
    defaultPrice: z.ZodEffects<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>, string, string | number>;
    priceL1: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL2: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL3: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL4: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    priceL5: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    costPrice: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    safetyQty: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodPipeline<z.ZodEffects<z.ZodUnion<[z.ZodString, z.ZodNumber]>, string, string | number>, z.ZodString>>>, string | null | undefined, unknown>;
    trackExpiry: z.ZodDefault<z.ZodBoolean>;
    insuranceApplicable: z.ZodDefault<z.ZodBoolean>;
}, "strict", z.ZodTypeAny, {
    name: string;
    itemTyCd: "FINISHED_PRODUCT" | "RAW_MATERIAL" | "SERVICE";
    originCountry: string;
    pkgUnitCd: string;
    qtyUnitCd: string;
    trackExpiry: boolean;
    itemClsCd: string;
    taxTyCd: "B" | "A" | "C" | "D";
    defaultPrice: string;
    insuranceApplicable: boolean;
    priceL1?: string | null | undefined;
    priceL2?: string | null | undefined;
    priceL3?: string | null | undefined;
    priceL4?: string | null | undefined;
    priceL5?: string | null | undefined;
    barcode?: string | null | undefined;
    batchNo?: string | null | undefined;
    safetyQty?: string | null | undefined;
    standardName?: string | null | undefined;
    categoryId?: string | null | undefined;
    costPrice?: string | null | undefined;
    itemCd?: string | undefined;
}, {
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
    itemCd?: string | undefined;
}>, {
    name: string;
    itemTyCd: "FINISHED_PRODUCT" | "RAW_MATERIAL" | "SERVICE";
    originCountry: string;
    pkgUnitCd: string;
    qtyUnitCd: string;
    trackExpiry: boolean;
    itemClsCd: string;
    taxTyCd: "B" | "A" | "C" | "D";
    defaultPrice: string;
    insuranceApplicable: boolean;
    priceL1?: string | null | undefined;
    priceL2?: string | null | undefined;
    priceL3?: string | null | undefined;
    priceL4?: string | null | undefined;
    priceL5?: string | null | undefined;
    barcode?: string | null | undefined;
    batchNo?: string | null | undefined;
    safetyQty?: string | null | undefined;
    standardName?: string | null | undefined;
    categoryId?: string | null | undefined;
    costPrice?: string | null | undefined;
    itemCd?: string | undefined;
}, {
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
    itemCd?: string | undefined;
}>;
export type UpdateItemInput = z.input<typeof updateItemSchema>;
export type UpdateItem = z.output<typeof updateItemSchema>;
export declare const setItemActiveSchema: z.ZodObject<{
    active: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    active: boolean;
}, {
    active: boolean;
}>;
export declare const listItemsQuerySchema: z.ZodObject<{
    q: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    categoryId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    type: z.ZodEffects<z.ZodOptional<z.ZodEnum<["RAW_MATERIAL", "FINISHED_PRODUCT", "SERVICE"]>>, "FINISHED_PRODUCT" | "RAW_MATERIAL" | "SERVICE" | undefined, unknown>;
    active: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean | undefined, "true" | "false" | undefined>;
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    type?: "FINISHED_PRODUCT" | "RAW_MATERIAL" | "SERVICE" | undefined;
    active?: boolean | undefined;
    q?: string | undefined;
    categoryId?: string | undefined;
}, {
    page?: number | undefined;
    type?: unknown;
    active?: "true" | "false" | undefined;
    pageSize?: number | undefined;
    q?: unknown;
    categoryId?: unknown;
}>;
export type ListItemsQuery = z.output<typeof listItemsQuerySchema>;
export type ItemDto = {
    id: string;
    itemCd: string;
    itemClsCd: string;
    itemTyCd: ProductType;
    name: string;
    standardName: string | null;
    categoryId: string | null;
    originCountry: string;
    pkgUnitCd: string;
    qtyUnitCd: string;
    taxTyCd: ItemTaxType;
    barcode: string | null;
    batchNo: string | null;
    /** Decimal strings with 2 decimals (VAT-inclusive). */
    defaultPrice: string;
    priceL1: string | null;
    priceL2: string | null;
    priceL3: string | null;
    priceL4: string | null;
    priceL5: string | null;
    costPrice: string;
    safetyQty: string | null;
    trackExpiry: boolean;
    insuranceApplicable: boolean;
    active: boolean;
    syncStatus: ItemSyncStatus;
    /** Last VSDC error while syncStatus is FAILED (the message went DEAD in the outbox). */
    syncError: string | null;
    /** ITEM_LOCKED_FIELDS can no longer change (sent to RRA or used in a document). */
    locked: boolean;
    createdAt: string;
    updatedAt: string;
};
export type ItemListDto = {
    data: ItemDto[];
    page: number;
    pageSize: number;
    total: number;
};
/** GET /items/:id/stock: one row per branch the caller is assigned to (ledger balance, CMSR-43). */
export type ItemStockDto = {
    branchId: string;
    branchName: string;
    bhfId: string;
    quantity: string;
};
/** Labels of the RRA sync badge in the items list (CMSR-35). */
export declare const ITEM_SYNC_LABELS: Record<ItemSyncStatus, string>;
/** POST /items/resync-failed: items queued again, and FAILED items skipped because a message is already waiting. */
export type ItemResyncResultDto = {
    queued: number;
    skipped: number;
};
/** POST /items/restore-from-rra: what the restore did. Skipped rows are listed with the reason. */
export type RestoreItemsResultDto = {
    created: number;
    updated: number;
    /** Items whose classification was taken from RRA because RRA modified it (rraModYn = Y). */
    reclassified: number;
    skipped: {
        itemCd: string | null;
        reason: string;
    }[];
};
/**
 * GET /items/lookup?barcode=&priceGroup=&customerId= (CMSR-36): the POS scan. With customerId the
 * customer's priceGroup applies (CMSR-38); otherwise the explicit priceGroup (1–5), if any.
 */
export declare const itemLookupQuerySchema: z.ZodObject<{
    barcode: z.ZodString;
    priceGroup: z.ZodEffects<z.ZodOptional<z.ZodNumber>, number | undefined, unknown>;
    /** The sale's customer (CMSR-38): their priceGroup applies and takes precedence over priceGroup. */
    customerId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strip", z.ZodTypeAny, {
    barcode: string;
    priceGroup?: number | undefined;
    customerId?: string | undefined;
}, {
    barcode: string;
    priceGroup?: unknown;
    customerId?: unknown;
}>;
export type ItemLookupQuery = z.output<typeof itemLookupQuerySchema>;
export type ItemLookupDto = {
    item: ItemDto;
    /** VAT-inclusive unit price for this sale (resolvePrice), 2 decimals. */
    price: string;
    /** Price group whose level was used, or null when defaultPrice applied. */
    priceGroup: number | null;
    /** Stock on hand in the active branch (ledger balance, CMSR-43); null for services. */
    availableQty: string | null;
};
