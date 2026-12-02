import { z } from 'zod';
export declare const tinSchema: z.ZodString;
export declare const bhfIdSchema: z.ZodString;
/** Fields a company may change after creation. The TIN is fixed (a TIN change is CMSR-21). */
export declare const updateCompanySchema: z.ZodObject<{
    legalName: z.ZodString;
    tradeName: z.ZodString;
    addressLine1: z.ZodString;
    addressLine2: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    addressLine3: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    phone: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    email: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    vatRegistered: z.ZodDefault<z.ZodBoolean>;
    currency: z.ZodDefault<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    legalName: string;
    tradeName: string;
    addressLine1: string;
    vatRegistered: boolean;
    currency: string;
    addressLine2?: string | undefined;
    addressLine3?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
}, {
    legalName: string;
    tradeName: string;
    addressLine1: string;
    addressLine2?: string | undefined;
    addressLine3?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
    vatRegistered?: boolean | undefined;
    currency?: string | undefined;
}>;
export declare const createCompanySchema: z.ZodObject<{
    legalName: z.ZodString;
    tradeName: z.ZodString;
    addressLine1: z.ZodString;
    addressLine2: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    addressLine3: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    phone: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    email: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    vatRegistered: z.ZodDefault<z.ZodBoolean>;
    currency: z.ZodDefault<z.ZodString>;
} & {
    tin: z.ZodString;
}, "strip", z.ZodTypeAny, {
    legalName: string;
    tradeName: string;
    addressLine1: string;
    vatRegistered: boolean;
    currency: string;
    tin: string;
    addressLine2?: string | undefined;
    addressLine3?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
}, {
    legalName: string;
    tradeName: string;
    addressLine1: string;
    tin: string;
    addressLine2?: string | undefined;
    addressLine3?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
    vatRegistered?: boolean | undefined;
    currency?: string | undefined;
}>;
/** Fields a branch may change. bhfId is assigned by RRA and fixed once created. */
export declare const updateBranchSchema: z.ZodObject<{
    name: z.ZodString;
    province: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    district: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    sector: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    location: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    managerName: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    managerTel: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    managerEmail: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    topMessage: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    bottomMessage: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    active: z.ZodDefault<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    name: string;
    active: boolean;
    province?: string | undefined;
    district?: string | undefined;
    sector?: string | undefined;
    location?: string | undefined;
    managerName?: string | undefined;
    managerTel?: string | undefined;
    managerEmail?: string | undefined;
    topMessage?: string | undefined;
    bottomMessage?: string | undefined;
}, {
    name: string;
    province?: string | undefined;
    district?: string | undefined;
    sector?: string | undefined;
    location?: string | undefined;
    managerName?: string | undefined;
    managerTel?: string | undefined;
    managerEmail?: string | undefined;
    topMessage?: string | undefined;
    bottomMessage?: string | undefined;
    active?: boolean | undefined;
}>;
export declare const createBranchSchema: z.ZodObject<{
    name: z.ZodString;
    province: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    district: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    sector: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    location: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    managerName: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    managerTel: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    managerEmail: z.ZodPipeline<z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>, z.ZodOptional<z.ZodString>>;
    topMessage: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    bottomMessage: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, string | undefined>;
    active: z.ZodDefault<z.ZodBoolean>;
} & {
    bhfId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    name: string;
    active: boolean;
    bhfId: string;
    province?: string | undefined;
    district?: string | undefined;
    sector?: string | undefined;
    location?: string | undefined;
    managerName?: string | undefined;
    managerTel?: string | undefined;
    managerEmail?: string | undefined;
    topMessage?: string | undefined;
    bottomMessage?: string | undefined;
}, {
    name: string;
    bhfId: string;
    province?: string | undefined;
    district?: string | undefined;
    sector?: string | undefined;
    location?: string | undefined;
    managerName?: string | undefined;
    managerTel?: string | undefined;
    managerEmail?: string | undefined;
    topMessage?: string | undefined;
    bottomMessage?: string | undefined;
    active?: boolean | undefined;
}>;
export declare const DEVICE_ENVIRONMENTS: readonly ["TEST", "PRODUCTION"];
export type DeviceEnvironment = (typeof DEVICE_ENVIRONMENTS)[number];
export declare const createDeviceSchema: z.ZodObject<{
    deviceSerial: z.ZodString;
    vsdcBaseUrl: z.ZodString;
    environment: z.ZodDefault<z.ZodEnum<["TEST", "PRODUCTION"]>>;
}, "strip", z.ZodTypeAny, {
    environment: "TEST" | "PRODUCTION";
    deviceSerial: string;
    vsdcBaseUrl: string;
}, {
    deviceSerial: string;
    vsdcBaseUrl: string;
    environment?: "TEST" | "PRODUCTION" | undefined;
}>;
export type CreateCompanyInput = z.input<typeof createCompanySchema>;
export type UpdateCompanyInput = z.input<typeof updateCompanySchema>;
export type CreateBranchInput = z.input<typeof createBranchSchema>;
export type UpdateBranchInput = z.input<typeof updateBranchSchema>;
export type CreateDeviceInput = z.input<typeof createDeviceSchema>;
export type CompanyDto = {
    id: string;
    tin: string;
    legalName: string;
    tradeName: string;
    addressLine1: string;
    addressLine2: string | null;
    addressLine3: string | null;
    phone: string | null;
    email: string | null;
    vatRegistered: boolean;
    currency: string;
    branchCount: number;
    createdAt: string;
    updatedAt: string;
};
export type BranchDto = {
    id: string;
    companyId: string;
    bhfId: string;
    name: string;
    isHq: boolean;
    province: string | null;
    district: string | null;
    sector: string | null;
    location: string | null;
    managerName: string | null;
    managerTel: string | null;
    managerEmail: string | null;
    topMessage: string | null;
    bottomMessage: string | null;
    active: boolean;
    deviceCount: number;
    /** Last time the RRA branch list reported this branch (CMSR-27); null = RRA never listed it. */
    rraSyncedAt: string | null;
    /** RRA branch status (bhfSttsCd, 01 = open). */
    rraStatusCode: string | null;
    /** The local branch disagrees with RRA (unknown to RRA, or closed at RRA but active here). */
    rraMismatch: boolean;
    createdAt: string;
    updatedAt: string;
};
export type DeviceDto = {
    id: string;
    branchId: string;
    branchName: string;
    bhfId: string;
    companyId: string;
    companyName: string;
    tin: string;
    deviceSerial: string;
    vsdcBaseUrl: string;
    environment: DeviceEnvironment;
    /** True once /initializer/selectInitInfo succeeded; sales are blocked until then. */
    initialized: boolean;
    initializedAt: string | null;
    dvcId: string | null;
    sdcId: string | null;
    mrcNo: string | null;
    lastSaleInvcNo: number;
    lastPchsInvcNo: number;
    lastSaleRcptNo: number;
    active: boolean;
    createdAt: string;
};
