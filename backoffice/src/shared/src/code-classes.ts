import { z } from 'zod';

/**
 * RRA code classes (VSDC spec v1.0.5 §4, synced from /code/selectCodes by CMSR-25). Dropdowns for RRA
 * fields read the codes of these classes from GET /api/v1/rra/codes?cls=…; the code values themselves
 * are never hard-coded (AGENTS.md §10).
 */
export const CODE_CLASSES = {
  TAX_TYPE: '04',
  COUNTRY: '05',
  PAYMENT_METHOD: '07',
  QUANTITY_UNIT: '10',
  TRANSACTION_PROGRESS: '11',
  STOCK_IO_TYPE: '12',
  TRANSACTION_TYPE: '14',
  TAXPAYER_STATUS: '15',
  PACKAGING_UNIT: '17',
  PRODUCT_TYPE: '24',
  IMPORT_ITEM_STATUS: '26',
  REGISTRATION_TYPE: '31',
  REFUND_REASON: '32',
  CURRENCY: '33',
  SALES_RECEIPT_TYPE: '37',
  PURCHASE_RECEIPT_TYPE: '38',
} as const;

export type CodeClassKey = keyof typeof CODE_CLASSES;
export type CodeClassCd = (typeof CODE_CLASSES)[CodeClassKey];

/** English names (spec §4 headings), used until the class name arrives from RRA. */
export const CODE_CLASS_LABELS: Record<CodeClassCd, string> = {
  '04': 'Tax type',
  '05': 'Country',
  '07': 'Payment method',
  '10': 'Unit of quantity',
  '11': 'Transaction progress',
  '12': 'Stock in/out type',
  '14': 'Transaction type',
  '15': 'Taxpayer status',
  '17': 'Packaging unit',
  '24': 'Product type',
  '26': 'Import item status',
  '31': 'Registration type',
  '32': 'Refund reason',
  '33': 'Currency',
  '37': 'Sales receipt type',
  '38': 'Purchase receipt type',
};

/** A code class id as sent by RRA: 2–5 characters (classes are 2 digits today). */
export const codeClassSchema = z.string().trim().regex(/^[0-9A-Za-z]{2,5}$/, 'Use a code class such as 04');

export const listRraCodesQuerySchema = z.object({
  cls: codeClassSchema,
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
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
