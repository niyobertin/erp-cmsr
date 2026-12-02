/**
 * Item ↔ VSDC mapping (CMSR-35, spec 4.10 /items/saveItems and 4.11 /items/selectItems).
 *
 * Item → saveItems: itemCd, itemClsCd, itemTyCd (enum → "1" | "2" | "3"), name → itemNm,
 * standardName → itemStdNm, originCountry → orgnNatCd, pkgUnitCd, qtyUnitCd, taxTyCd, batchNo → btchNo,
 * barcode → bcd, defaultPrice → dftPrc, priceL1..5 → grpPrcL1..5, safetyQty → sftyQty,
 * insuranceApplicable → isrcAplcbYn (Y/N), active → useYn (Y/N). Decimals are sent as numbers with
 * 2 decimals (ROUND_HALF_UP), empty values as null. `tin` and `bhfId` are added by the outbox worker
 * from the device.
 *
 * selectItems → Item is the reverse; `parseSelectedItem` checks one row and returns null fields as null.
 */
import { Prisma, type Item, type ProductType } from '@prisma/client';
import { ITEM_CODE_SEQUENCE_DIGITS, ITEM_TAX_TYPES, PRODUCT_TYPE_DIGIT } from '@cmsr/shared';
import type { ItemSave } from '@cmsr/vsdc-types';
import { z } from 'zod';

/** decimal.js, as bundled by Prisma (AGENTS §3: money maths with decimal.js only). */
const Decimal = Prisma.Decimal;

export const SAVE_ITEMS_PATH = '/items/saveItems';
export const SELECT_ITEMS_PATH = '/items/selectItems';
/** Full restore: every item RRA holds for the TIN (the issue's lastReqDt). */
export const RESTORE_LAST_REQ_DT = '20000101000000';

export type ItemActor = { username: string; fullName: string | null };

type DecimalLike = { toString(): string } | string | number;

/** Decimal(18,2) / Decimal(13,2) → JSON number with 2 decimals, null stays null. */
export function vsdcAmount(value: DecimalLike | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return new Decimal(value.toString()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

const yn = (value: boolean): 'Y' | 'N' => (value ? 'Y' : 'N');
const emptyToNull = (value: string | null | undefined): string | null => (value && value.trim() ? value.trim() : null);

export type MappableItem = Pick<
  Item,
  | 'itemCd'
  | 'itemClsCd'
  | 'itemTyCd'
  | 'name'
  | 'standardName'
  | 'originCountry'
  | 'pkgUnitCd'
  | 'qtyUnitCd'
  | 'taxTyCd'
  | 'batchNo'
  | 'barcode'
  | 'defaultPrice'
  | 'priceL1'
  | 'priceL2'
  | 'priceL3'
  | 'priceL4'
  | 'priceL5'
  | 'safetyQty'
  | 'insuranceApplicable'
  | 'active'
>;

/** The saveItems body without tin / bhfId. Key order follows the spec sample. */
export function toSaveItemsReq(item: MappableItem, actor: ItemActor): ItemSave {
  const actorName = actor.fullName || actor.username;
  return {
    itemCd: item.itemCd,
    itemClsCd: item.itemClsCd,
    itemTyCd: PRODUCT_TYPE_DIGIT[item.itemTyCd],
    itemNm: item.name,
    itemStdNm: emptyToNull(item.standardName),
    orgnNatCd: item.originCountry,
    pkgUnitCd: item.pkgUnitCd,
    qtyUnitCd: item.qtyUnitCd,
    taxTyCd: item.taxTyCd as ItemSave['taxTyCd'],
    btchNo: emptyToNull(item.batchNo),
    bcd: emptyToNull(item.barcode),
    dftPrc: vsdcAmount(item.defaultPrice) as number,
    grpPrcL1: vsdcAmount(item.priceL1),
    grpPrcL2: vsdcAmount(item.priceL2),
    grpPrcL3: vsdcAmount(item.priceL3),
    grpPrcL4: vsdcAmount(item.priceL4),
    grpPrcL5: vsdcAmount(item.priceL5),
    addInfo: null,
    sftyQty: vsdcAmount(item.safetyQty),
    isrcAplcbYn: yn(item.insuranceApplicable),
    useYn: yn(item.active),
    // The catalogue does not keep who first registered an item, so regr* and modr* are both the user
    // making this change (as in the spec sample and the users backup, CMSR-24).
    regrNm: actorName,
    regrId: actor.username,
    modrNm: actorName,
    modrId: actor.username,
  };
}

/* ---------- selectItems → Item ---------- */

const DIGIT_TO_TYPE = Object.fromEntries(Object.entries(PRODUCT_TYPE_DIGIT).map(([type, digit]) => [digit, type])) as Record<
  '1' | '2' | '3',
  ProductType
>;

const text = (max: number) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => (value == null ? null : String(value).trim() || null))
    .refine((value) => value === null || value.length <= max, `At most ${max} characters`);
const required = (max: number) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .pipe(z.string().min(1).max(max));
const amount = z
  .union([z.number(), z.string()])
  .nullish()
  .transform((value, ctx) => {
    if (value == null || value === '') return null;
    try {
      const decimal = new Decimal(String(value).trim());
      if (decimal.isNegative()) throw new Error('negative');
      return decimal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Invalid amount ${String(value)}` });
      return z.NEVER;
    }
  });
const ynFlag = z
  .string()
  .nullish()
  .transform((value) => (value ?? '').trim().toUpperCase() === 'Y');

const selectedItemSchema = z.object({
  itemCd: required(20).refine((value) => new RegExp(`\\d{${ITEM_CODE_SEQUENCE_DIGITS}}$`).test(value), 'itemCd must end with the 7-digit sequence'),
  itemClsCd: required(10),
  itemTyCd: z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .pipe(z.enum(['1', '2', '3']))
    .transform((digit) => DIGIT_TO_TYPE[digit]),
  itemNm: required(200),
  itemStdNm: text(200),
  orgnNatCd: required(5),
  pkgUnitCd: required(5),
  qtyUnitCd: required(5),
  taxTyCd: z
    .string()
    .transform((value) => value.trim().toUpperCase())
    .pipe(z.enum(ITEM_TAX_TYPES)),
  btchNo: text(10),
  bcd: text(20),
  dftPrc: amount.refine((value) => value !== null && new Decimal(value).greaterThan(0), 'dftPrc must be greater than 0'),
  grpPrcL1: amount,
  grpPrcL2: amount,
  grpPrcL3: amount,
  grpPrcL4: amount,
  grpPrcL5: amount,
  sftyQty: amount,
  isrcAplcbYn: ynFlag,
  useYn: z
    .string()
    .nullish()
    .transform((value) => (value ?? 'Y').trim().toUpperCase() !== 'N'),
  rraModYn: ynFlag,
});

/** The Item columns RRA holds, as decimal strings (no float touches money). */
export type SelectedItem = {
  itemCd: string;
  rraModified: boolean;
  data: {
    itemClsCd: string;
    itemTyCd: ProductType;
    name: string;
    standardName: string | null;
    originCountry: string;
    pkgUnitCd: string;
    qtyUnitCd: string;
    taxTyCd: string;
    batchNo: string | null;
    barcode: string | null;
    defaultPrice: string;
    priceL1: string | null;
    priceL2: string | null;
    priceL3: string | null;
    priceL4: string | null;
    priceL5: string | null;
    safetyQty: string | null;
    insuranceApplicable: boolean;
    active: boolean;
  };
};

export type ParsedSelectedItem = { ok: true; item: SelectedItem } | { ok: false; itemCd: string | null; reason: string };

export function parseSelectedItem(raw: unknown): ParsedSelectedItem {
  const parsed = selectedItemSchema.safeParse(raw);
  if (!parsed.success) {
    const itemCd = raw && typeof raw === 'object' && 'itemCd' in raw ? String((raw as { itemCd: unknown }).itemCd ?? '') || null : null;
    const issue = parsed.error.issues[0];
    return { ok: false, itemCd, reason: issue ? `${issue.path.join('.') || 'item'}: ${issue.message}` : 'Invalid item' };
  }
  const row = parsed.data;
  return {
    ok: true,
    item: {
      itemCd: row.itemCd,
      rraModified: row.rraModYn,
      data: {
        itemClsCd: row.itemClsCd,
        itemTyCd: row.itemTyCd,
        name: row.itemNm,
        standardName: row.itemStdNm,
        originCountry: row.orgnNatCd,
        pkgUnitCd: row.pkgUnitCd,
        qtyUnitCd: row.qtyUnitCd,
        taxTyCd: row.taxTyCd,
        batchNo: row.btchNo,
        barcode: row.bcd,
        defaultPrice: row.dftPrc as string,
        priceL1: row.grpPrcL1,
        priceL2: row.grpPrcL2,
        priceL3: row.grpPrcL3,
        priceL4: row.grpPrcL4,
        priceL5: row.grpPrcL5,
        safetyQty: row.sftyQty,
        insuranceApplicable: row.isrcAplcbYn,
        active: row.useYn,
      },
    },
  };
}

/** "RW1NTXU0000006" → { prefix: "RW1NTXU", sequence: 6 }. */
export function splitItemCode(itemCd: string): { prefix: string; sequence: number } | null {
  const match = new RegExp(`^(.+?)(\\d{${ITEM_CODE_SEQUENCE_DIGITS}})$`).exec(itemCd);
  if (!match) return null;
  return { prefix: match[1]!, sequence: Number(match[2]) };
}
