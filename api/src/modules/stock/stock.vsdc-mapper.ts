/**
 * Stock movement → VSDC (CMSR-43, spec /stock/saveStockItems and /stockMaster/saveStockMaster, RRA #72–#74).
 * Mapped exactly as the CMSR-43 issue's sample: ocrnDt yyyyMMdd (Africa/Kigali), amounts with
 * 2 decimals (ROUND_HALF_UP), quantities with up to 3 decimals (Decimal(13,3), nothing is lost),
 * pkg = qty (no package conversion is kept), totDcAmt 0, splyAmt = taxblAmt = totAmt = qty × prc
 * (prices are VAT-inclusive). `tin` and `bhfId` are added by the outbox worker from the device.
 */
import { Decimal, toVsdcDate } from '@cmsr/shared';
import type { SaveStockItemsBody, SaveStockMasterBody } from '@cmsr/vsdc-types';

export const SAVE_STOCK_MASTER_PATH = '/stockMaster/saveStockMaster';

export type StockActor = { username: string; fullName: string | null };

type DecimalLike = { toString(): string } | string | number;

export const vsdcMoney = (value: DecimalLike): number => new Decimal(value.toString()).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
export const vsdcQty = (value: DecimalLike): number => new Decimal(value.toString()).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toNumber();

export type MappableMovement = {
  sarNo: number;
  orgSarNo: number;
  registrationType: string;
  custTin: string | null;
  custNm: string | null;
  custBhfId: string | null;
  sarTyCd: string;
  occurredAt: Date;
  totTaxblAmt: DecimalLike;
  totTaxAmt: DecimalLike;
  totAmt: DecimalLike;
  remark: string | null;
};

export type MappableLine = {
  itemSeq: number;
  qty: DecimalLike;
  unitPrice: DecimalLike;
  taxTyCd: string;
  taxableAmt: DecimalLike;
  taxAmt: DecimalLike;
  totalAmt: DecimalLike;
  expiryDate: Date | null;
  item: { itemCd: string; itemClsCd: string; name: string; barcode: string | null; pkgUnitCd: string; qtyUnitCd: string };
};

const actorFields = (actor: StockActor) => {
  const name = actor.fullName || actor.username;
  return { regrId: actor.username, regrNm: name, modrNm: name, modrId: actor.username };
};

/** saveStockItems body without tin / bhfId. Key order follows the issue's sample. */
export function toSaveStockItemsReq(movement: MappableMovement, lines: MappableLine[], actor: StockActor): Omit<SaveStockItemsBody, 'tin' | 'bhfId'> {
  const actorData = actorFields(actor);
  return {
    sarNo: movement.sarNo,
    orgSarNo: movement.orgSarNo,
    regTyCd: movement.registrationType as 'A' | 'M',
    custTin: movement.custTin,
    custNm: movement.custNm,
    custBhfId: movement.custBhfId,
    sarTyCd: movement.sarTyCd,
    ocrnDt: toVsdcDate(movement.occurredAt),
    totItemCnt: lines.length,
    totTaxblAmt: vsdcMoney(movement.totTaxblAmt),
    totTaxAmt: vsdcMoney(movement.totTaxAmt),
    totAmt: vsdcMoney(movement.totAmt),
    remark: movement.remark,
    ...actorData,
    itemList: lines.map((line) => ({
      itemSeq: line.itemSeq,
      itemCd: line.item.itemCd,
      itemClsCd: line.item.itemClsCd,
      itemNm: line.item.name,
      bcd: line.item.barcode,
      pkgUnitCd: line.item.pkgUnitCd,
      pkg: vsdcQty(line.qty),
      qtyUnitCd: line.item.qtyUnitCd,
      qty: vsdcQty(line.qty),
      // expiryDate is a calendar date (@db.Date, UTC midnight): format its UTC parts, not Kigali time.
      itemExprDt: line.expiryDate ? line.expiryDate.toISOString().slice(0, 10).replace(/-/g, '') : null,
      prc: vsdcMoney(line.unitPrice),
      splyAmt: vsdcMoney(line.taxableAmt),
      totDcAmt: 0,
      taxblAmt: vsdcMoney(line.taxableAmt),
      taxTyCd: line.taxTyCd,
      taxAmt: vsdcMoney(line.taxAmt),
      totAmt: vsdcMoney(line.totalAmt),
    })),
  };
}

/** saveStockMaster body without tin / bhfId: the item's remaining quantity after the movement. */
export function toSaveStockMasterReq(itemCd: string, rsdQty: DecimalLike, actor: StockActor): Omit<SaveStockMasterBody, 'tin' | 'bhfId'> {
  const actorData = actorFields(actor);
  return { itemCd, rsdQty: vsdcQty(rsdQty), ...actorData };
}
