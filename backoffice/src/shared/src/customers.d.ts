import { z } from 'zod';
/**
 * Customer master (CMSR-38, RRA #62), shared by the API, the back office and the POS. A TIN is checked
 * with RRA (/customers/selectCustomer) when it is set or changed; customers with a TIN are backed up to
 * RRA with /branches/saveBrancheCustomers.
 */
/** Who creates and edits customers: anyone who sells (the POS quick-create too). */
export declare const CUSTOMER_WRITE_PERMISSIONS: readonly ["sales.create"];
/** Deactivating / reactivating a customer is a settings task. */
export declare const CUSTOMER_ACTIVE_PERMISSIONS: readonly ["settings.manage"];
/** Who reads customers: sellers, managers (settings), reports and the read-only Auditor. */
export declare const CUSTOMER_READ_PERMISSIONS: readonly ["sales.create", "settings.manage", "reports.all", "audit.view"];
/** GET /rra/taxpayers/:tin: customer forms (sales) and supplier forms (purchases, CMSR-41). */
export declare const TAXPAYER_LOOKUP_PERMISSIONS: readonly ["sales.create", "items.manage", "purchases.manage"];
/** Digits of a custNo (spec: custNo CHAR 9). */
export declare const CUSTOMER_NO_DIGITS = 9;
export declare function formatCustomerNo(sequence: number): string;
export declare const TIN_PATTERN: RegExp;
/** Rwandan mobile number: 07 followed by 8 digits. */
export declare const MOBILE_PATTERN: RegExp;
export declare const createCustomerSchema: z.ZodEffects<z.ZodObject<{
    tin: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    name: z.ZodString;
    mobile: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    email: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    address: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    isBusiness: z.ZodDefault<z.ZodBoolean>;
    priceGroup: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodNumber>>, number | null | undefined, unknown>;
    creditLimit: z.ZodEffects<z.ZodString, string, unknown>;
    paymentTermDays: z.ZodEffects<z.ZodNumber, number, unknown>;
}, "strict", z.ZodTypeAny, {
    name: string;
    isBusiness: boolean;
    creditLimit: string;
    paymentTermDays: number;
    email?: string | undefined;
    tin?: string | undefined;
    priceGroup?: number | null | undefined;
    mobile?: string | undefined;
    address?: string | undefined;
}, {
    name: string;
    email?: unknown;
    tin?: unknown;
    priceGroup?: unknown;
    mobile?: unknown;
    address?: unknown;
    isBusiness?: boolean | undefined;
    creditLimit?: unknown;
    paymentTermDays?: unknown;
}>, {
    name: string;
    isBusiness: boolean;
    creditLimit: string;
    paymentTermDays: number;
    email?: string | undefined;
    tin?: string | undefined;
    priceGroup?: number | null | undefined;
    mobile?: string | undefined;
    address?: string | undefined;
}, {
    name: string;
    email?: unknown;
    tin?: unknown;
    priceGroup?: unknown;
    mobile?: unknown;
    address?: unknown;
    isBusiness?: boolean | undefined;
    creditLimit?: unknown;
    paymentTermDays?: unknown;
}>;
export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
export type CreateCustomer = z.output<typeof createCustomerSchema>;
/** PUT /customers/:id: the full customer (custNo is generated and never edited). */
export declare const updateCustomerSchema: z.ZodEffects<z.ZodObject<{
    custNo: z.ZodOptional<z.ZodString>;
    tin: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    name: z.ZodString;
    mobile: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    email: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    address: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    isBusiness: z.ZodDefault<z.ZodBoolean>;
    priceGroup: z.ZodEffects<z.ZodOptional<z.ZodNullable<z.ZodNumber>>, number | null | undefined, unknown>;
    creditLimit: z.ZodEffects<z.ZodString, string, unknown>;
    paymentTermDays: z.ZodEffects<z.ZodNumber, number, unknown>;
}, "strict", z.ZodTypeAny, {
    name: string;
    isBusiness: boolean;
    creditLimit: string;
    paymentTermDays: number;
    email?: string | undefined;
    tin?: string | undefined;
    priceGroup?: number | null | undefined;
    mobile?: string | undefined;
    address?: string | undefined;
    custNo?: string | undefined;
}, {
    name: string;
    email?: unknown;
    tin?: unknown;
    priceGroup?: unknown;
    mobile?: unknown;
    address?: unknown;
    isBusiness?: boolean | undefined;
    creditLimit?: unknown;
    paymentTermDays?: unknown;
    custNo?: string | undefined;
}>, {
    name: string;
    isBusiness: boolean;
    creditLimit: string;
    paymentTermDays: number;
    email?: string | undefined;
    tin?: string | undefined;
    priceGroup?: number | null | undefined;
    mobile?: string | undefined;
    address?: string | undefined;
    custNo?: string | undefined;
}, {
    name: string;
    email?: unknown;
    tin?: unknown;
    priceGroup?: unknown;
    mobile?: unknown;
    address?: unknown;
    isBusiness?: boolean | undefined;
    creditLimit?: unknown;
    paymentTermDays?: unknown;
    custNo?: string | undefined;
}>;
export type UpdateCustomerInput = z.input<typeof updateCustomerSchema>;
export type UpdateCustomer = z.output<typeof updateCustomerSchema>;
export declare const setCustomerActiveSchema: z.ZodObject<{
    active: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    active: boolean;
}, {
    active: boolean;
}>;
export declare const listCustomersQuerySchema: z.ZodObject<{
    /** Name, TIN, mobile or custNo. */
    q: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    isBusiness: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean | undefined, "true" | "false" | undefined>;
    active: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean | undefined, "true" | "false" | undefined>;
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    active?: boolean | undefined;
    q?: string | undefined;
    isBusiness?: boolean | undefined;
}, {
    page?: number | undefined;
    active?: "true" | "false" | undefined;
    pageSize?: number | undefined;
    q?: unknown;
    isBusiness?: "true" | "false" | undefined;
}>;
export type ListCustomersQuery = z.output<typeof listCustomersQuerySchema>;
export declare const taxpayerParamsSchema: z.ZodObject<{
    tin: z.ZodString;
}, "strip", z.ZodTypeAny, {
    tin: string;
}, {
    tin: string;
}>;
/** RRA backup state; null when the customer has no TIN (nothing to back up). */
export declare const CUSTOMER_SYNC_STATUSES: readonly ["PENDING", "SENT", "FAILED"];
export type CustomerSyncStatus = (typeof CUSTOMER_SYNC_STATUSES)[number];
export declare const CUSTOMER_SYNC_LABELS: Record<CustomerSyncStatus | 'NONE', string>;
export type CustomerDto = {
    id: string;
    custNo: string;
    tin: string | null;
    name: string;
    mobile: string | null;
    email: string | null;
    address: string | null;
    isBusiness: boolean;
    priceGroup: number | null;
    /** Decimal string, 2 decimals. */
    creditLimit: string;
    paymentTermDays: number;
    active: boolean;
    syncStatus: CustomerSyncStatus | null;
    syncError: string | null;
    createdAt: string;
    updatedAt: string;
};
export type CustomerListDto = {
    data: CustomerDto[];
    page: number;
    pageSize: number;
    total: number;
};
/** RRA taxpayer status (spec 4.2): A active, D discarded. */
export declare const TAXPAYER_STATUS_LABELS: Record<string, string>;
/** GET /rra/taxpayers/:tin: the taxpayer registered with RRA under this TIN. */
export type TaxpayerDto = {
    tin: string;
    name: string;
    /** taxprSttsCd: "A" active ("D" discarded answers 422 TAXPAYER_DISCARDED). */
    status: string;
    province: string | null;
    district: string | null;
    sector: string | null;
    location: string | null;
};
/** One-line address from the RRA location (most specific first), for the customer address field. */
export declare function taxpayerAddress(taxpayer: Pick<TaxpayerDto, 'location' | 'sector' | 'district' | 'province'>): string;
