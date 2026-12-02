import { z } from 'zod';
/**
 * Supplier master and supplier → item mapping (CMSR-41). Once a supplier's item code (spplrItemCd /
 * bcncItemCd on RRA purchase lines) is mapped to one of our items, later RRA purchases from that
 * supplier map that line automatically (RRA purchase inbox, step 46).
 */
/** purchases.manage writes suppliers and their item mappings. */
export declare const SUPPLIER_WRITE_PERMISSIONS: readonly ["purchases.manage"];
/** Who reads suppliers: buyers, reports and the read-only Auditor. */
export declare const SUPPLIER_READ_PERMISSIONS: readonly ["purchases.manage", "reports.all", "audit.view"];
export declare const createSupplierSchema: z.ZodObject<{
    tin: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    name: z.ZodString;
    phone: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    email: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    address: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    paymentTermDays: z.ZodEffects<z.ZodNumber, number, unknown>;
}, "strict", z.ZodTypeAny, {
    name: string;
    paymentTermDays: number;
    phone?: string | undefined;
    email?: string | undefined;
    tin?: string | undefined;
    address?: string | undefined;
}, {
    name: string;
    phone?: unknown;
    email?: unknown;
    tin?: unknown;
    address?: unknown;
    paymentTermDays?: unknown;
}>;
export type CreateSupplierInput = z.input<typeof createSupplierSchema>;
export type CreateSupplier = z.output<typeof createSupplierSchema>;
/** PUT /suppliers/:id: the full supplier. */
export declare const updateSupplierSchema: z.ZodObject<{
    tin: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    name: z.ZodString;
    phone: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    email: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    address: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    paymentTermDays: z.ZodEffects<z.ZodNumber, number, unknown>;
}, "strict", z.ZodTypeAny, {
    name: string;
    paymentTermDays: number;
    phone?: string | undefined;
    email?: string | undefined;
    tin?: string | undefined;
    address?: string | undefined;
}, {
    name: string;
    phone?: unknown;
    email?: unknown;
    tin?: unknown;
    address?: unknown;
    paymentTermDays?: unknown;
}>;
export type UpdateSupplierInput = CreateSupplierInput;
export type UpdateSupplier = CreateSupplier;
export declare const setSupplierActiveSchema: z.ZodObject<{
    active: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    active: boolean;
}, {
    active: boolean;
}>;
export declare const listSuppliersQuerySchema: z.ZodObject<{
    /** Name (contains) or the start of the TIN or phone number. */
    q: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    active: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean | undefined, "true" | "false" | undefined>;
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    active?: boolean | undefined;
    q?: string | undefined;
}, {
    page?: number | undefined;
    active?: "true" | "false" | undefined;
    pageSize?: number | undefined;
    q?: unknown;
}>;
export type ListSuppliersQuery = z.output<typeof listSuppliersQuerySchema>;
export type SupplierDto = {
    id: string;
    tin: string | null;
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    paymentTermDays: number;
    active: boolean;
    /** Number of supplier item codes mapped to our items. */
    itemMapCount: number;
    createdAt: string;
    updatedAt: string;
};
export type SupplierListDto = {
    data: SupplierDto[];
    page: number;
    pageSize: number;
    total: number;
};
/** The supplier's own item code as it arrives on RRA purchase lines (itemCd up to 20 characters). */
export declare const supplierItemCdSchema: z.ZodString;
/** POST /suppliers/:id/item-maps: map (or re-map) one supplier item code to one of our items. */
export declare const upsertSupplierItemMapSchema: z.ZodObject<{
    supplierItemCd: z.ZodString;
    itemId: z.ZodString;
}, "strict", z.ZodTypeAny, {
    itemId: string;
    supplierItemCd: string;
}, {
    itemId: string;
    supplierItemCd: string;
}>;
export type UpsertSupplierItemMap = z.output<typeof upsertSupplierItemMapSchema>;
export type SupplierItemMapDto = {
    supplierItemCd: string;
    itemId: string;
    itemCd: string;
    itemName: string;
    itemActive: boolean;
    updatedAt: string;
};
