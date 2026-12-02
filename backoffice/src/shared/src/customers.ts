import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/**
 * Customer master (CMSR-38, RRA #62), shared by the API, the back office and the POS. A TIN is checked
 * with RRA (/customers/selectCustomer) when it is set or changed; customers with a TIN are backed up to
 * RRA with /branches/saveBrancheCustomers.
 */

/** Who creates and edits customers: anyone who sells (the POS quick-create too). */
export const CUSTOMER_WRITE_PERMISSIONS = [PERMISSIONS.SALES_CREATE] as const;
/** Deactivating / reactivating a customer is a settings task. */
export const CUSTOMER_ACTIVE_PERMISSIONS = [PERMISSIONS.SETTINGS_MANAGE] as const;
/** Who reads customers: sellers, managers (settings), reports and the read-only Auditor. */
export const CUSTOMER_READ_PERMISSIONS = [
  PERMISSIONS.SALES_CREATE,
  PERMISSIONS.SETTINGS_MANAGE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;
/** GET /rra/taxpayers/:tin: customer forms (sales) and supplier forms (purchases, CMSR-41). */
export const TAXPAYER_LOOKUP_PERMISSIONS = [PERMISSIONS.SALES_CREATE, PERMISSIONS.ITEMS_MANAGE, PERMISSIONS.PURCHASES_MANAGE] as const;

/** Digits of a custNo (spec: custNo CHAR 9). */
export const CUSTOMER_NO_DIGITS = 9;

export function formatCustomerNo(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1 || sequence >= 10 ** CUSTOMER_NO_DIGITS) {
    throw new RangeError(`custNo sequence out of range: ${sequence}`);
  }
  return String(sequence).padStart(CUSTOMER_NO_DIGITS, '0');
}

export const TIN_PATTERN = /^\d{9}$/;
/** Rwandan mobile number: 07 followed by 8 digits. */
export const MOBILE_PATTERN = /^07\d{8}$/;

const customerTinSchema = z.string().trim().regex(TIN_PATTERN, 'A TIN has 9 digits');

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const optionalText = (max: number, message: string) =>
  z.preprocess(blank, z.string().trim().max(max, message).optional());

const customerFields = {
  tin: z.preprocess(blank, customerTinSchema.optional()),
  name: z
    .string({ required_error: 'Enter the customer name' })
    .trim()
    .min(1, 'Enter the customer name')
    .max(60, 'At most 60 characters'),
  mobile: z.preprocess(
    blank,
    z.string().trim().regex(MOBILE_PATTERN, 'Use a mobile number like 0788123456').optional(),
  ),
  email: z.preprocess(blank, z.string().trim().max(50, 'At most 50 characters').email('Enter a valid email').optional()),
  address: optionalText(300, 'At most 300 characters'),
  isBusiness: z.boolean().default(false),
  priceGroup: z.preprocess(
    (value) => (value === '' ? null : value),
    z.coerce.number().int().min(1, 'Price group 1 to 5').max(5, 'Price group 1 to 5').nullable().optional(),
  ),
  creditLimit: z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? '0' : value),
    z.coerce
      .string()
      .trim()
      .regex(/^\d{1,16}(\.\d{1,2})?$/, 'Enter an amount of 0 or more with up to 2 decimals'),
  ),
  paymentTermDays: z.preprocess(
    (value) => (value === '' || value === undefined || value === null ? 0 : value),
    z.coerce.number().int('Whole days only').min(0, 'Payment terms cannot be negative').max(3650, 'At most 3650 days'),
  ),
};

/** Business customers need a TIN: their sales carry custTin and a purchase code (step 32). */
function businessNeedsTin(value: { isBusiness?: boolean; tin?: string }, ctx: z.RefinementCtx) {
  if (value.isBusiness && !value.tin) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['tin'], message: 'A business customer needs a TIN' });
  }
}

export const createCustomerSchema = z.object(customerFields).strict().superRefine(businessNeedsTin);
export type CreateCustomerInput = z.input<typeof createCustomerSchema>;
export type CreateCustomer = z.output<typeof createCustomerSchema>;

/** PUT /customers/:id: the full customer (custNo is generated and never edited). */
export const updateCustomerSchema = z
  .object({ ...customerFields, custNo: z.string().trim().max(9).optional() })
  .strict()
  .superRefine(businessNeedsTin);
export type UpdateCustomerInput = z.input<typeof updateCustomerSchema>;
export type UpdateCustomer = z.output<typeof updateCustomerSchema>;

export const setCustomerActiveSchema = z.object({ active: z.boolean() }).strict();

const booleanQuery = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === 'true'));

export const listCustomersQuerySchema = z.object({
  /** Name, TIN, mobile or custNo. */
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  isBusiness: booleanQuery,
  active: booleanQuery,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListCustomersQuery = z.output<typeof listCustomersQuerySchema>;

export const taxpayerParamsSchema = z.object({ tin: customerTinSchema });

/** RRA backup state; null when the customer has no TIN (nothing to back up). */
export const CUSTOMER_SYNC_STATUSES = ['PENDING', 'SENT', 'FAILED'] as const;
export type CustomerSyncStatus = (typeof CUSTOMER_SYNC_STATUSES)[number];
export const CUSTOMER_SYNC_LABELS: Record<CustomerSyncStatus | 'NONE', string> = {
  PENDING: 'Pending',
  SENT: 'Sent',
  FAILED: 'Failed',
  NONE: 'No TIN',
};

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

export type CustomerListDto = { data: CustomerDto[]; page: number; pageSize: number; total: number };

/** RRA taxpayer status (spec 4.2): A active, D discarded. */
export const TAXPAYER_STATUS_LABELS: Record<string, string> = { A: 'Active', D: 'Discarded' };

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
export function taxpayerAddress(taxpayer: Pick<TaxpayerDto, 'location' | 'sector' | 'district' | 'province'>): string {
  return [taxpayer.location, taxpayer.sector, taxpayer.district, taxpayer.province]
    .map((part) => part?.trim())
    .filter((part, index, all): part is string => Boolean(part) && all.indexOf(part) === index)
    .join(', ');
}
