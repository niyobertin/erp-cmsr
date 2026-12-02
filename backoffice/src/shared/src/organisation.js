import { z } from 'zod';
/**
 * Company, branch and device schemas (CMSR-19), shared by the API (validation + OpenAPI) and the
 * back office (forms). Empty optional text fields are sent as "" by forms and stored as null.
 */
const optionalText = (max) => z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .optional()
    .transform((value) => (value ? value : undefined));
const requiredText = (label, max) => z.string().trim().min(1, `${label} is required`).max(max, `At most ${max} characters`);
export const tinSchema = z.string().trim().regex(/^\d{9}$/, 'TIN must be exactly 9 digits');
export const bhfIdSchema = z.string().trim().regex(/^\d{2}$/, 'Branch ID must be 2 digits, e.g. 00');
const optionalEmail = z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => (value ? value : undefined))
    .pipe(z.string().email('Enter a valid email address').optional());
const optionalPhone = z
    .string()
    .trim()
    .max(20)
    .optional()
    .transform((value) => (value ? value : undefined))
    .pipe(z.string().regex(/^\+?[0-9 ]{7,20}$/, 'Enter a valid phone number').optional());
/** Fields a company may change after creation. The TIN is fixed (a TIN change is CMSR-21). */
export const updateCompanySchema = z.object({
    legalName: requiredText('Legal name', 60),
    tradeName: requiredText('Trade name', 60),
    // Receipt header address: line 1 is required, lines 2 and 3 are optional (product decision, 2026-11-30;
    // the repo previously read RRA #33 as requiring all three).
    addressLine1: requiredText('Address line 1', 60),
    addressLine2: optionalText(60),
    addressLine3: optionalText(60),
    phone: optionalPhone,
    email: optionalEmail,
    vatRegistered: z.boolean().default(true),
    currency: z.string().trim().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code').default('RWF'),
});
export const createCompanySchema = updateCompanySchema.extend({ tin: tinSchema });
/** Fields a branch may change. bhfId is assigned by RRA and fixed once created. */
export const updateBranchSchema = z.object({
    name: requiredText('Branch name', 60),
    province: optionalText(100),
    district: optionalText(100),
    sector: optionalText(100),
    location: optionalText(100),
    managerName: optionalText(60),
    managerTel: optionalPhone,
    managerEmail: optionalEmail,
    topMessage: optionalText(20),
    bottomMessage: optionalText(20),
    active: z.boolean().default(true),
});
export const createBranchSchema = updateBranchSchema.extend({ bhfId: bhfIdSchema });
export const DEVICE_ENVIRONMENTS = ['TEST', 'PRODUCTION'];
export const createDeviceSchema = z.object({
    deviceSerial: requiredText('Device serial number', 100),
    vsdcBaseUrl: z.string().trim().url('Enter the VSDC address, e.g. http://vsdc:8080/rra'),
    environment: z.enum(DEVICE_ENVIRONMENTS).default('TEST'),
});
//# sourceMappingURL=organisation.js.map