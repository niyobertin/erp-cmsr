import { z } from 'zod';
/**
 * RRA code classes (VSDC spec v1.0.5 §4, synced from /code/selectCodes by CMSR-25). Dropdowns for RRA
 * fields read the codes of these classes from GET /api/v1/rra/codes?cls=…; the code values themselves
 * are never hard-coded (AGENTS.md §10).
 */
export declare const CODE_CLASSES: {
    readonly TAX_TYPE: "04";
    readonly COUNTRY: "05";
    readonly PAYMENT_METHOD: "07";
    readonly QUANTITY_UNIT: "10";
    readonly TRANSACTION_PROGRESS: "11";
    readonly STOCK_IO_TYPE: "12";
    readonly TRANSACTION_TYPE: "14";
    readonly TAXPAYER_STATUS: "15";
    readonly PACKAGING_UNIT: "17";
    readonly PRODUCT_TYPE: "24";
    readonly IMPORT_ITEM_STATUS: "26";
    readonly REGISTRATION_TYPE: "31";
    readonly REFUND_REASON: "32";
    readonly CURRENCY: "33";
    readonly SALES_RECEIPT_TYPE: "37";
    readonly PURCHASE_RECEIPT_TYPE: "38";
};
export type CodeClassKey = keyof typeof CODE_CLASSES;
export type CodeClassCd = (typeof CODE_CLASSES)[CodeClassKey];
/** English names (spec §4 headings), used until the class name arrives from RRA. */
export declare const CODE_CLASS_LABELS: Record<CodeClassCd, string>;
/** A code class id as sent by RRA: 2–5 characters (classes are 2 digits today). */
export declare const codeClassSchema: z.ZodString;
export declare const listRraCodesQuerySchema: z.ZodObject<{
    cls: z.ZodString;
    includeInactive: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean, "true" | "false" | undefined>;
}, "strip", z.ZodTypeAny, {
    cls: string;
    includeInactive: boolean;
}, {
    cls: string;
    includeInactive?: "true" | "false" | undefined;
}>;
export type ListRraCodesQuery = z.output<typeof listRraCodesQuerySchema>;
export type RraCodeDto = {
    cls: string;
    cd: string;
    name: string;
    description: string | null;
    sortOrder: number;
    /** userDfnCd1–3: class-specific values, e.g. the tax rate in class 04. */
    userDfnCd1: string | null;
    userDfnCd2: string | null;
    userDfnCd3: string | null;
    active: boolean;
};
export type RraCodeClassDto = {
    cls: string;
    name: string;
    description: string | null;
    active: boolean;
    codes: RraCodeDto[];
};
