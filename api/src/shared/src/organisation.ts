import { z } from 'zod';

/**
 * Company, branch and device schemas (CMSR-19), shared by the API (validation + OpenAPI) and the
 * back office (forms). Empty optional text fields are sent as "" by forms and stored as null.
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .optional()
    .transform((value) => (value ? value : undefined));

const requiredText = (label: string, max: number) =>
  z.string().trim().min(1, `${label} is required`).max(max, `At most ${max} characters`);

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

/** The TIN is optional: a form sends "" when it is empty. */
export const optionalTinSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value : undefined))
  .pipe(tinSchema.optional());

export const createCompanySchema = updateCompanySchema.extend({ tin: optionalTinSchema });

/** The company's fields plus a TIN to add or correct; refused once a device of the company is initialized. */
export const updateCompanyWithTinSchema = updateCompanySchema.extend({ tin: optionalTinSchema });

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

export const DEVICE_ENVIRONMENTS = ['TEST', 'PRODUCTION'] as const;
export type DeviceEnvironment = (typeof DEVICE_ENVIRONMENTS)[number];

export const createDeviceSchema = z.object({
  deviceSerial: requiredText('Device serial number', 100),
  vsdcBaseUrl: z.string().trim().url('Enter the VSDC address, e.g. http://vsdc:8080/rra'),
  environment: z.enum(DEVICE_ENVIRONMENTS).default('TEST'),
});

export type CreateCompanyInput = z.input<typeof createCompanySchema>;
export type UpdateCompanyInput = z.input<typeof updateCompanyWithTinSchema>;
export type CreateBranchInput = z.input<typeof createBranchSchema>;
export type UpdateBranchInput = z.input<typeof updateBranchSchema>;
export type CreateDeviceInput = z.input<typeof createDeviceSchema>;

/** Device fields that may change. The serial and environment are fixed once the device is initialized. */
export const updateDeviceSchema = createDeviceSchema.partial().refine((value) => Object.keys(value).length > 0, 'Nothing to change');
export type UpdateDeviceInput = z.input<typeof updateDeviceSchema>;

export type CompanyDto = {
  id: string;
  tin: string | null;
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
  tin: string | null;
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
  /** CMSR-33: when the VSDC host last reached RRA; null = not recorded yet. */
  lastRraContactAt: string | null;
  /** 'RRA_OFFLINE_24H' while sales are blocked by the 24-hour rule. */
  salesBlockedReason: string | null;
  active: boolean;
  createdAt: string;
};
