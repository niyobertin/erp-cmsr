import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/**
 * Item catalogue (CMSR-34), shared by the API and the back office. RRA fields (item class, origin,
 * packaging unit, quantity unit, tax type) are checked against the synced RRA lists on the server
 * (CodesService.assertValid / item classes validate); this schema checks only their shape.
 */

/** items.manage writes the catalogue. */
export const ITEM_MANAGE_PERMISSIONS = [PERMISSIONS.ITEMS_MANAGE] as const;

/**
 * Who reads the catalogue (GET /items, Catalogue > Items): everyone who sells, buys or moves items,
 * reports, and the read-only Auditor (AGENTS §4).
 */
export const ITEM_READ_PERMISSIONS = [
  PERMISSIONS.ITEMS_MANAGE,
  PERMISSIONS.SALES_CREATE,
  PERMISSIONS.PURCHASES_MANAGE,
  PERMISSIONS.IMPORTS_MANAGE,
  PERMISSIONS.STOCK_ADJUST,
  PERMISSIONS.STOCK_TRANSFER,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

export const PRODUCT_TYPES = ['RAW_MATERIAL', 'FINISHED_PRODUCT', 'SERVICE'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

/** RRA itemTyCd (code class 24) for each product type: the digit in the itemCd. */
export const PRODUCT_TYPE_DIGIT: Record<ProductType, '1' | '2' | '3'> = {
  RAW_MATERIAL: '1',
  FINISHED_PRODUCT: '2',
  SERVICE: '3',
};

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  RAW_MATERIAL: 'Raw material',
  FINISHED_PRODUCT: 'Finished product',
  SERVICE: 'Service',
};

export const ITEM_SYNC_STATUSES = ['PENDING', 'SENT', 'FAILED'] as const;
export type ItemSyncStatus = (typeof ITEM_SYNC_STATUSES)[number];

/** RRA tax types (code class 04). Rates come from RRA; only the letters are fixed by the spec. */
export const ITEM_TAX_TYPES = ['A', 'B', 'C', 'D'] as const;
export type ItemTaxType = (typeof ITEM_TAX_TYPES)[number];

/** Number of digits of the sequence at the end of an itemCd. */
export const ITEM_CODE_SEQUENCE_DIGITS = 7;

/** Price levels L1–L5 (price groups use them from step 19). */
export const PRICE_LEVELS = ['priceL1', 'priceL2', 'priceL3', 'priceL4', 'priceL5'] as const;
export type PriceLevelField = (typeof PRICE_LEVELS)[number];

/**
 * Fields that make up the itemCd or that RRA keys the item on. They cannot change once the item was
 * sent to RRA or used in a document (409 ITEM_LOCKED).
 */
export const ITEM_LOCKED_FIELDS = ['itemTyCd', 'originCountry', 'pkgUnitCd', 'qtyUnitCd'] as const;

/**
 * itemCd prefix (spec 4.17): origin country (2) + product type digit (1) + packaging unit (2) +
 * quantity unit (1–3). Example: RW + 2 + NT + U = "RW2NTU".
 */
export function itemCodePrefix(input: {
  originCountry: string;
  itemTyCd: ProductType;
  pkgUnitCd: string;
  qtyUnitCd: string;
}): string {
  return `${input.originCountry.trim()}${PRODUCT_TYPE_DIGIT[input.itemTyCd]}${input.pkgUnitCd.trim()}${input.qtyUnitCd.trim()}`;
}

/** The full itemCd: prefix + 7-digit sequence, e.g. RW2NTU0000001. */
export function formatItemCode(prefix: string, sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1 || sequence >= 10 ** ITEM_CODE_SEQUENCE_DIGITS) {
    throw new RangeError(`itemCd sequence out of range: ${sequence}`);
  }
  return prefix + String(sequence).padStart(ITEM_CODE_SEQUENCE_DIGITS, '0');
}

/** Empty string → undefined, so an untouched optional form field is simply absent. */
const blank = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/** An RRA code value (classes 05, 10, 17): letters and digits, upper case. */
const rraCode = (label: string, min: number, max: number) =>
  z
    .string({ required_error: `Choose the ${label}` })
    .trim()
    .toUpperCase()
    .min(min, `Choose the ${label}`)
    .max(max, `Invalid ${label}`)
    .regex(/^[0-9A-Z]+$/, `Invalid ${label}`);

/** A decimal amount sent as a string or number, kept as a string so no float touches money. */
const decimalString = (label: string, scale: number, maxInt: number) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .pipe(
      z
        .string()
        .regex(
          new RegExp(`^\\d{1,${maxInt}}(\\.\\d{1,${scale}})?$`),
          `${label}: use a number with at most ${scale} decimals`,
        ),
    );

const money = (label: string) => decimalString(label, 2, 16);
const optionalMoney = (label: string) => z.preprocess(blank, money(label).nullable().optional());

const positiveMoney = (label: string) =>
  money(label).refine((value) => /[1-9]/.test(value), `${label} must be greater than 0`);

const optionalText = (max: number, message: string) =>
  z.preprocess(blank, z.string().trim().max(max, message).nullable().optional());

const itemFields = {
  itemClsCd: z
    .string({ required_error: 'Choose the item classification' })
    .trim()
    .min(1, 'Choose the item classification')
    .max(10, 'Invalid item classification')
    .regex(/^\d+$/, 'Invalid item classification'),
  itemTyCd: z.enum(PRODUCT_TYPES, { errorMap: () => ({ message: 'Choose the product type' }) }),
  name: z
    .string({ required_error: 'Enter the item name' })
    .trim()
    .min(1, 'Enter the item name')
    .max(200, 'At most 200 characters'),
  standardName: optionalText(200, 'At most 200 characters'),
  categoryId: z.preprocess(blank, z.string().uuid().nullable().optional()),
  originCountry: rraCode('origin country', 2, 2),
  pkgUnitCd: rraCode('packaging unit', 2, 2),
  qtyUnitCd: rraCode('quantity unit', 1, 3),
  taxTyCd: z.enum(ITEM_TAX_TYPES, {
    errorMap: () => ({ message: 'Choose the tax type (A, B, C or D)' }),
  }),
  barcode: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .max(20, 'At most 20 characters')
      .regex(/^[0-9A-Za-z-]+$/, 'Use letters, digits or "-"')
      .nullable()
      .optional(),
  ),
  batchNo: optionalText(10, 'At most 10 characters'),
  defaultPrice: positiveMoney('Default price'),
  priceL1: optionalMoney('Price L1'),
  priceL2: optionalMoney('Price L2'),
  priceL3: optionalMoney('Price L3'),
  priceL4: optionalMoney('Price L4'),
  priceL5: optionalMoney('Price L5'),
  costPrice: optionalMoney('Cost price'),
  safetyQty: z.preprocess(blank, decimalString('Safety stock', 2, 11).nullable().optional()),
  trackExpiry: z.boolean().default(false),
  insuranceApplicable: z.boolean().default(false),
};

/** Fields that only make sense for goods held in stock; a service never has them. */
export const SERVICE_EXCLUDED_FIELDS = ['barcode', 'batchNo', 'safetyQty', 'trackExpiry'] as const;

const servicesHaveNoStockFields = <
  T extends {
    itemTyCd: ProductType;
    trackExpiry: boolean;
    barcode?: string | null;
    batchNo?: string | null;
    safetyQty?: string | null;
  },
>(
  value: T,
  ctx: z.RefinementCtx,
) => {
  if (value.itemTyCd !== 'SERVICE') return;
  const messages = {
    barcode: 'Services have no barcode',
    batchNo: 'Services have no batch number',
    safetyQty: 'Services have no safety stock',
    trackExpiry: 'Services cannot track expiry',
  } as const;
  for (const field of SERVICE_EXCLUDED_FIELDS) {
    const present = field === 'trackExpiry' ? value.trackExpiry : value[field] != null;
    if (present)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: messages[field] });
  }
};

/** POST /items. itemCd is never sent: the server generates it. */
export const createItemSchema = z
  .object(itemFields)
  .strict()
  .superRefine(servicesHaveNoStockFields);
export type CreateItemInput = z.input<typeof createItemSchema>;
export type CreateItem = z.output<typeof createItemSchema>;

/**
 * PUT /items/:id: the full item. itemCd is read-only (a different value answers 409 ITEM_CODE_READ_ONLY);
 * ITEM_LOCKED_FIELDS must keep their values once the item is locked (409 ITEM_LOCKED).
 */
export const updateItemSchema = z
  .object({
    ...itemFields,
    /** Optional echo of the current itemCd (forms send the whole item); any other value answers 409. */
    itemCd: z.string().trim().max(20).optional(),
  })
  .strict()
  .superRefine(servicesHaveNoStockFields);
export type UpdateItemInput = z.input<typeof updateItemSchema>;
export type UpdateItem = z.output<typeof updateItemSchema>;

export const setItemActiveSchema = z.object({ active: z.boolean() }).strict();

const booleanQuery = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === 'true'));

export const listItemsQuerySchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(100).optional()),
  categoryId: z.preprocess(blank, z.string().uuid().optional()),
  type: z.preprocess(blank, z.enum(PRODUCT_TYPES).optional()),
  active: booleanQuery,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListItemsQuery = z.output<typeof listItemsQuerySchema>;

export type ItemDto = {
  id: string;
  itemCd: string;
  itemClsCd: string;
  itemTyCd: ProductType;
  name: string;
  standardName: string | null;
  categoryId: string | null;
  originCountry: string;
  pkgUnitCd: string;
  qtyUnitCd: string;
  taxTyCd: ItemTaxType;
  barcode: string | null;
  batchNo: string | null;
  /** Decimal strings with 2 decimals (VAT-inclusive). */
  defaultPrice: string;
  priceL1: string | null;
  priceL2: string | null;
  priceL3: string | null;
  priceL4: string | null;
  priceL5: string | null;
  costPrice: string;
  safetyQty: string | null;
  trackExpiry: boolean;
  insuranceApplicable: boolean;
  active: boolean;
  syncStatus: ItemSyncStatus;
  /** Last VSDC error while syncStatus is FAILED (the message went DEAD in the outbox). */
  syncError: string | null;
  /** ITEM_LOCKED_FIELDS can no longer change (sent to RRA or used in a document). */
  locked: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ItemListDto = { data: ItemDto[]; page: number; pageSize: number; total: number };

/** GET /items/:id/stock: one row per branch the caller is assigned to (ledger balance, CMSR-43). */
export type ItemStockDto = {
  branchId: string;
  branchName: string;
  bhfId: string;
  quantity: string;
};

/** Labels of the RRA sync badge in the items list (CMSR-35). */
export const ITEM_SYNC_LABELS: Record<ItemSyncStatus, string> = {
  PENDING: 'Pending',
  SENT: 'Sent',
  FAILED: 'Failed',
};

/** POST /items/resync-failed: items queued again, and FAILED items skipped because a message is already waiting. */
export type ItemResyncResultDto = { queued: number; skipped: number };

/** POST /items/restore-from-rra: what the restore did. Skipped rows are listed with the reason. */
export type RestoreItemsResultDto = {
  created: number;
  updated: number;
  /** Items whose classification was taken from RRA because RRA modified it (rraModYn = Y). */
  reclassified: number;
  skipped: { itemCd: string | null; reason: string }[];
};

/**
 * GET /items/lookup?barcode=&priceGroup=&customerId= (CMSR-36): the POS scan. With customerId the
 * customer's priceGroup applies (CMSR-38); otherwise the explicit priceGroup (1–5), if any.
 */
export const itemLookupQuerySchema = z.object({
  barcode: z
    .string({ required_error: 'Scan or type a barcode' })
    .trim()
    .min(1, 'Scan or type a barcode')
    .max(20, 'At most 20 characters'),
  priceGroup: z.preprocess(
    blank,
    z.coerce.number().int().min(1, 'Price group 1 to 5').max(5, 'Price group 1 to 5').optional(),
  ),
  /** The sale's customer (CMSR-38): their priceGroup applies and takes precedence over priceGroup. */
  customerId: z.preprocess(blank, z.string().uuid('Unknown customer').optional()),
});
export type ItemLookupQuery = z.output<typeof itemLookupQuerySchema>;

export type ItemLookupDto = {
  item: ItemDto;
  /** VAT-inclusive unit price for this sale (resolvePrice), 2 decimals. */
  price: string;
  /** Price group whose level was used, or null when defaultPrice applied. */
  priceGroup: number | null;
  /** Stock on hand in the active branch (ledger balance, CMSR-43); null for services. */
  availableQty: string | null;
};
