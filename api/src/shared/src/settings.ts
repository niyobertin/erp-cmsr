import { z } from 'zod';

/**
 * Known application settings (CMSR-20). Each key has its own value schema and default; the API
 * rejects unknown keys. Every change needs a reason, which is stored in the audit log.
 */
export const SETTING_DEFINITIONS = {
  softwareVersion: {
    label: 'Software version printed on receipts',
    schema: z.string().trim().regex(/^\d+\.\d+\.\d+$/, 'Use a version like 1.0.0'),
    defaultValue: '1.0.0',
  },
  receiptWidth: {
    label: 'Receipt printer width (mm)',
    schema: z.union([z.literal(58), z.literal(80)], { errorMap: () => ({ message: 'Receipt width must be 58 or 80 mm' }) }),
    defaultValue: 80,
  },
  defaultWarehouseId: {
    label: 'Default warehouse for stock operations',
    schema: z.string().trim().max(50).nullable(),
    defaultValue: null,
  },
  /** CMSR-39: a sale without buyer TIN needs the buyer's mobile number. Off = walk-in sales need nothing. */
  /** CMSR-50 / CMSR-49: line discount anyone may give; above it needs sales.discount.override. */
  maxLineDiscountPct: {
    label: 'Largest line discount (%) without manager permission',
    schema: z.number({ invalid_type_error: 'Enter a percentage' }).min(0, '0 to 100').max(100, '0 to 100'),
    defaultValue: 0,
  },
  requireClientMobile: {
    label: 'Require the buyer mobile number on every sale (RRA)',
    schema: z.boolean({ invalid_type_error: 'Choose yes or no' }),
    // RRA #35: the client's mobile goes on the receipt, and stands in for the TIN when there is none.
    defaultValue: true,
  },
} as const;

export type SettingKey = keyof typeof SETTING_DEFINITIONS;
export const SETTING_KEYS = Object.keys(SETTING_DEFINITIONS) as [SettingKey, ...SettingKey[]];
export const settingKeySchema = z.enum(SETTING_KEYS);

export type SettingsDto = { [K in SettingKey]: z.infer<(typeof SETTING_DEFINITIONS)[K]['schema']> };

export const updateSettingSchema = z.object({
  value: z.unknown().refine((value) => value !== undefined, 'value is required'),
  reason: z.string().trim().min(3, 'Give a reason of at least 3 characters').max(200),
});
export type UpdateSettingInput = z.infer<typeof updateSettingSchema>;

/** Validates a value for a known key; throws a ZodError when it does not fit. */
export function parseSettingValue<K extends SettingKey>(key: K, value: unknown): SettingsDto[K] {
  return SETTING_DEFINITIONS[key].schema.parse(value) as SettingsDto[K];
}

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
export type VersionDto = { cisName: string; cisVersion: string; softwareVersion: string; buildHash: string };
