import { z } from 'zod';
/**
 * Known application settings (CMSR-20). Each key has its own value schema and default; the API
 * rejects unknown keys. Every change needs a reason, which is stored in the audit log.
 */
export declare const SETTING_DEFINITIONS: {
    readonly softwareVersion: {
        readonly label: "Software version printed on receipts";
        readonly schema: z.ZodString;
        readonly defaultValue: "1.0.0";
    };
    readonly receiptWidth: {
        readonly label: "Receipt printer width (mm)";
        readonly schema: z.ZodUnion<[z.ZodLiteral<58>, z.ZodLiteral<80>]>;
        readonly defaultValue: 80;
    };
    readonly defaultWarehouseId: {
        readonly label: "Default warehouse for stock operations";
        readonly schema: z.ZodNullable<z.ZodString>;
        readonly defaultValue: null;
    };
    /** CMSR-39: a sale without buyer TIN needs the buyer's mobile number. Off = walk-in sales need nothing. */
    /** CMSR-50 / CMSR-49: line discount anyone may give; above it needs sales.discount.override. */
    readonly maxLineDiscountPct: {
        readonly label: "Largest line discount (%) without manager permission";
        readonly schema: z.ZodNumber;
        readonly defaultValue: 0;
    };
    readonly requireMobileWithoutTin: {
        readonly label: "Require the buyer mobile number on sales without TIN";
        readonly schema: z.ZodBoolean;
        readonly defaultValue: false;
    };
};
export type SettingKey = keyof typeof SETTING_DEFINITIONS;
export declare const SETTING_KEYS: [SettingKey, ...SettingKey[]];
export declare const settingKeySchema: z.ZodEnum<["softwareVersion" | "receiptWidth" | "defaultWarehouseId" | "maxLineDiscountPct" | "requireMobileWithoutTin", ...("softwareVersion" | "receiptWidth" | "defaultWarehouseId" | "maxLineDiscountPct" | "requireMobileWithoutTin")[]]>;
export type SettingsDto = {
    [K in SettingKey]: z.infer<(typeof SETTING_DEFINITIONS)[K]['schema']>;
};
export declare const updateSettingSchema: z.ZodObject<{
    value: z.ZodEffects<z.ZodUnknown, {} | null, unknown>;
    reason: z.ZodString;
}, "strip", z.ZodTypeAny, {
    value: {} | null;
    reason: string;
}, {
    reason: string;
    value?: unknown;
}>;
export type UpdateSettingInput = z.infer<typeof updateSettingSchema>;
/** Validates a value for a known key; throws a ZodError when it does not fit. */
export declare function parseSettingValue<K extends SettingKey>(key: K, value: unknown): SettingsDto[K];
export type TaxRateDto = {
    code: string;
    name: string;
    /** Percentage as a 2-decimal string (no floats for rates), e.g. "18.00". */
    rate: string;
    sortOrder: number;
    active: boolean;
    source: 'SEED' | 'RRA';
};
/** Response of GET /api/v1/version. */
export type VersionDto = {
    cisName: string;
    cisVersion: string;
    softwareVersion: string;
    buildHash: string;
};
