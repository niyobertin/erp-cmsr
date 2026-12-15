/**
 * Manual purchases and purchase returns (CMSR-63, test T23).
 *
 *  - create: a purchase from a supplier without EBM (regTyCd M, rcptTyCd P, APPROVED). Prices are
 *    VAT-inclusive; taxes come from the tax engine with each item's tax type. One transaction: device purchase
 *    number → Purchase + lines → outbox savePurchases → stock in 02 at cost excluding VAT (moves the
 *    weighted average; queues saveStockItems + saveStockMaster).
 *  - return: goods sent back to the supplier (rcptTyCd R, pchsSttsCd 05 Refunded, orgInvcNo = the original
 *    purchase number) with its own purchase number; stock out 12 at the current average (never below zero).
 *    The original is locked FOR UPDATE and a line can never be returned beyond what was purchased minus what
 *    earlier returns took. Lines keep the original's itemSeq in the database; the VSDC gets them renumbered.
 */
import { accountingHook } from '../accounting/accounting.hooks.js';
import { Prisma } from '@prisma/client';
import {
  addDaysIso,
  kigaliDayStart,
  toKigaliIsoDate,
  toVsdcDate,
  toVsdcDateTime,
  type CreatePurchase,
  type ListPurchasesQuery,
  type PurchaseDetailDto,
  type PurchaseListDto,
  type PurchaseReturn,
  type PurchaseRowDto,
} from '@cmsr/shared';
import { computeLine, computeTotals, round2, type TaxType } from '@cmsr/tax-engine';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import { prisma } from '../../lib/prisma.js';
import * as ledger from '../stock/stockLedger.service.js';
import { taxRates } from '../stock/stock.tax.js';
import { resolveWarehouse } from '../stock/warehouses.service.js';
import { nextPurchaseInvcNo, type PurchaseContext } from './incoming.service.js';
import { PURCHASE_SOURCE_TYPE, SAVE_PURCHASES_PATH } from './purchases.onSent.js';

type Tx = Prisma.TransactionClient;
const D = Prisma.Decimal;
const d2 = (value: Prisma.Decimal.Value) => new D(value).toFixed(2);
const n2 = (value: Prisma.Decimal.Value) => Number(new D(value).toFixed(2));

type PurchaseWithLines = Prisma.PurchaseGetPayload<{
  include: { lines: { include: { item: { select: { itemCd: true; itemClsCd: true; name: true; barcode: true } } } } };
}>;
const withLines = { lines: { orderBy: { itemSeq: 'asc' }, include: { item: { select: { itemCd: true, itemClsCd: true, name: true, barcode: true } } } } } as const;

/** savePurchases body (without tin / bhfId) for a stored manual purchase or return. */
function savePurchasesBody(purchase: PurchaseWithLines, user: { username: string; fullName: string | null }, now: Date, original?: { invcNo: number | null } | null) {
  const regr = user.fullName || user.username;
  const isReturn = purchase.receiptTypeCd === 'R';
  return {
    invcNo: purchase.invcNo,
    orgInvcNo: isReturn ? (original?.invcNo ?? purchase.orgInvcNo) : 0,
    spplrTin: purchase.spplrTin,
    spplrBhfId: purchase.spplrBhfId,
    spplrNm: purchase.supplierName,
    spplrInvcNo: purchase.spplrInvcNo === null ? null : Number(purchase.spplrInvcNo),
    regTyCd: purchase.registrationType,
    pchsTyCd: purchase.purchaseTypeCd,
    rcptTyCd: purchase.receiptTypeCd,
    pmtTyCd: purchase.paymentTypeCd,
    pchsSttsCd: isReturn ? '05' : '02',
    cfmDt: toVsdcDateTime(purchase.createdAt),
    pchsDt: toVsdcDate(purchase.purchasedAt),
    wrhsDt: isReturn ? '' : toVsdcDateTime(purchase.warehousedAt ?? now),
    cnclReqDt: '',
    cnclDt: '',
    rfdDt: isReturn ? toVsdcDateTime(now) : '',
    totItemCnt: purchase.lines.length,
    taxblAmtA: n2(purchase.taxblAmtA),
    taxblAmtB: n2(purchase.taxblAmtB),
    taxblAmtC: n2(purchase.taxblAmtC),
    taxblAmtD: n2(purchase.taxblAmtD),
    taxRtA: n2(purchase.taxRtA),
    taxRtB: n2(purchase.taxRtB),
    taxRtC: n2(purchase.taxRtC),
    taxRtD: n2(purchase.taxRtD),
    taxAmtA: n2(purchase.taxAmtA),
    taxAmtB: n2(purchase.taxAmtB),
    taxAmtC: n2(purchase.taxAmtC),
    taxAmtD: n2(purchase.taxAmtD),
    totTaxblAmt: n2(purchase.totTaxblAmt),
    totTaxAmt: n2(purchase.totTaxAmt),
    totAmt: n2(purchase.totalAmount),
    remark: purchase.remark,
    regrNm: regr,
    regrId: user.username,
    modrNm: regr,
    modrId: user.username,
    itemList: purchase.lines.map((line, index) => ({
      itemSeq: index + 1,
      itemCd: line.item?.itemCd ?? line.spplrItemCd,
      itemClsCd: line.item?.itemClsCd ?? line.spplrItemClsCd,
      itemNm: line.item?.name ?? line.spplrItemNm,
      bcd: line.item?.barcode ?? '',
      spplrItemClsCd: line.spplrItemClsCd,
      spplrItemCd: line.spplrItemCd,
      spplrItemNm: line.spplrItemNm,
      pkgUnitCd: line.pkgUnitCd,
      pkg: n2(line.pkg),
      qtyUnitCd: line.qtyUnitCd,
      qty: n2(line.qty),
      prc: n2(line.unitPrice),
      splyAmt: n2(line.supplyAmt),
      dcRt: n2(line.discountRate),
      dcAmt: n2(line.discountAmt),
      taxblAmt: n2(line.taxableAmt),
      taxTyCd: line.taxTyCd,
      taxAmt: n2(line.taxAmt),
      totAmt: n2(line.totalAmt),
      itemExprDt: line.expiryDate ? toVsdcDate(line.expiryDate) : null,
    })),
  };
}

type PricedLine = { itemSeq: number; itemId: string; qty: Prisma.Decimal; unitPrice: Prisma.Decimal; discountRate: Prisma.Decimal; taxTyCd: TaxType; expiryDate: Date | null };

/** Tax engine on the lines; returns line rows and the totals columns. */
async function price(tx: Tx, lines: PricedLine[]) {
  const rates = await taxRates(tx, lines.map((line) => line.taxTyCd));
  const taxed = lines.map((line) => ({ line, tax: computeLine({ qty: line.qty, unitPrice: line.unitPrice, discountRate: line.discountRate, taxTyCd: line.taxTyCd }, rates) }));
  const totals = computeTotals(taxed.map(({ tax }) => tax), rates);
  return { taxed, totals };
}

function totalsData(totals: ReturnType<typeof computeTotals>) {
  return {
    taxblAmtA: d2(totals.taxblAmtA),
    taxblAmtB: d2(totals.taxblAmtB),
    taxblAmtC: d2(totals.taxblAmtC),
    taxblAmtD: d2(totals.taxblAmtD),
    taxRtA: d2(totals.taxRtA),
    taxRtB: d2(totals.taxRtB),
    taxRtC: d2(totals.taxRtC),
    taxRtD: d2(totals.taxRtD),
    taxAmtA: d2(totals.taxAmtA),
    taxAmtB: d2(totals.taxAmtB),
    taxAmtC: d2(totals.taxAmtC),
    taxAmtD: d2(totals.taxAmtD),
    totTaxblAmt: d2(totals.totTaxblAmt),
    totTaxAmt: d2(totals.totTaxAmt),
    totalAmount: d2(totals.totAmt),
  };
}

/** Cost per unit excluding VAT (purchase VAT is claimed back). */
const netUnitCost = (taxableAmt: Prisma.Decimal.Value, taxAmt: Prisma.Decimal.Value, qty: Prisma.Decimal.Value) =>
  round2(new D(taxableAmt).minus(taxAmt).dividedBy(qty)).toString();

export async function createPurchase(input: CreatePurchase, ctx: PurchaseContext): Promise<PurchaseDetailDto> {
  const id = await prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, companyId: ctx.companyId } });
    if (!supplier) throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found', { field: 'supplierId' });
    if (!supplier.active) throw new AppError(422, 'SUPPLIER_INACTIVE', `${supplier.name} is deactivated`, { field: 'supplierId' });
    if (input.purchaseDate > toKigaliIsoDate()) throw new AppError(422, 'PURCHASE_DATE_FUTURE', 'The purchase date cannot be in the future', { field: 'purchaseDate' });
    const items = new Map((await tx.item.findMany({ where: { id: { in: input.lines.map((line) => line.itemId) }, companyId: ctx.companyId } })).map((item) => [item.id, item]));
    input.lines.forEach((line, index) => {
      const item = items.get(line.itemId);
      if (!item) throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', { field: `lines.${index}.itemId` });
      if (!item.active) throw new AppError(422, 'ITEM_INACTIVE', `${item.name} is deactivated`, { field: `lines.${index}.itemId` });
      if (item.trackExpiry && !line.expiryDate) throw new AppError(422, 'EXPIRY_REQUIRED', `${item.name} is tracked by expiry: enter the expiry date of this delivery`, { field: `lines.${index}.expiryDate` });
    });
    const { taxed, totals } = await price(
      tx,
      input.lines.map((line, index) => ({
        itemSeq: index + 1,
        itemId: line.itemId,
        qty: new D(line.qty),
        unitPrice: new D(line.unitPrice),
        discountRate: new D(line.discountRate),
        taxTyCd: items.get(line.itemId)!.taxTyCd as TaxType,
        expiryDate: line.expiryDate ? new Date(`${line.expiryDate}T00:00:00Z`) : null,
      })),
    );
    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.warehouseId);
    const invcNo = await nextPurchaseInvcNo(tx, deviceId);
    const now = new Date();
    const purchase = await tx.purchase.create({
      data: {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        purchaseNo: String(invcNo),
        supplierName: supplier.name,
        purchasedAt: kigaliDayStart(input.purchaseDate),
        deviceId,
        warehouseId: warehouse.id,
        invcNo,
        registrationType: 'M',
        receiptTypeCd: 'P',
        paymentTypeCd: input.paymentTypeCd,
        status: 'APPROVED',
        supplierId: supplier.id,
        spplrTin: supplier.tin,
        spplrBhfId: supplier.tin ? '00' : null,
        spplrInvcNo: input.supplierInvoiceNo ?? null,
        purchaseCode: input.purchaseCode ?? null,
        warehousedAt: now,
        remark: input.remark ?? null,
        createdById: ctx.userId,
        ...totalsData(totals),
        // CMSR-70: a credit purchase (payment type 02) is owed to the supplier until payments reduce it.
        openBalance: input.paymentTypeCd === '02' ? d2(totals.totAmt) : '0',
        lines: {
          create: taxed.map(({ line, tax }) => {
            const item = items.get(line.itemId)!;
            return {
              itemSeq: line.itemSeq,
              itemId: item.id,
              pkgUnitCd: item.pkgUnitCd,
              pkg: d2(line.qty),
              qtyUnitCd: item.qtyUnitCd,
              qty: line.qty.toFixed(3),
              unitPrice: d2(line.unitPrice),
              supplyAmt: d2(tax.supplyAmt),
              discountRate: d2(line.discountRate),
              discountAmt: d2(tax.discountAmt),
              taxTyCd: tax.taxTyCd,
              taxableAmt: d2(tax.taxableAmt),
              taxAmt: d2(tax.taxAmt),
              totalAmt: d2(tax.totalAmt),
              expiryDate: line.expiryDate,
            };
          }),
        },
      },
      include: withLines,
    });
    const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { username: true, fullName: true } });
    await enqueue(tx, {
      deviceId,
      endpoint: SAVE_PURCHASES_PATH,
      sourceType: PURCHASE_SOURCE_TYPE,
      sourceId: purchase.id,
      payload: savePurchasesBody(purchase, user, now) as unknown as Prisma.InputJsonValue,
    });
    await ledger.post(tx, {
      branchId: ctx.branchId,
      deviceId,
      warehouseId: warehouse.id,
      sarTyCd: '02',
      registrationType: 'M',
      occurredAt: now,
      sourceType: 'PURCHASE',
      sourceId: purchase.id,
      custTin: supplier.tin,
      custNm: supplier.name.slice(0, 60),
      userId: ctx.userId,
      lines: purchase.lines.map((line) => ({
        itemId: line.itemId!,
        qty: line.qty.toString(),
        unitPrice: line.unitPrice.toString(),
        unitCost: netUnitCost(line.taxableAmt, line.taxAmt, line.qty),
        expiryDate: line.expiryDate,
      })),
    });
    await accountingHook.postPurchase(tx, purchase.id);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'Purchase',
      entityId: purchase.id,
      after: { invcNo, supplier: supplier.name, totAmt: d2(totals.totAmt), lines: purchase.lines.length },
      ip: ctx.ip,
    });
    return purchase.id;
  });
  return getPurchase(id, ctx);
}

export async function createPurchaseReturn(originalId: string, input: PurchaseReturn, ctx: PurchaseContext): Promise<PurchaseDetailDto> {
  const id = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Purchase" WHERE "id" = ${originalId}::uuid FOR UPDATE`;
    const original = await tx.purchase.findFirst({ where: { id: originalId, companyId: ctx.companyId, branchId: ctx.branchId }, include: withLines });
    if (!original) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found');
    if (original.receiptTypeCd !== 'P' || original.status !== 'APPROVED' || !original.deviceId) {
      throw new AppError(422, 'PURCHASE_NOT_RETURNABLE', 'Only an approved purchase can be returned');
    }
    const returned = await returnedQtyBySeq(tx, original.id);
    const seqs = input.lines.map((line) => line.itemSeq);
    if (new Set(seqs).size !== seqs.length) throw new AppError(422, 'DUPLICATE_RETURN_LINE', 'A line can only appear once per return', { field: 'lines' });
    const picked = input.lines.map((line, index) => {
      const source = original.lines.find((candidate) => candidate.itemSeq === line.itemSeq);
      if (!source || !source.itemId) throw new AppError(422, 'RETURN_LINE_INVALID', 'This line is not on the purchase', { field: `lines.${index}.itemSeq` });
      const available = new D(source.qty).minus(returned.get(source.itemSeq) ?? 0);
      const qty = new D(line.qty);
      if (qty.greaterThan(available)) {
        throw new AppError(422, 'RETURN_EXCEEDS_PURCHASED', `Only ${available.toFixed(3)} of ${source.item?.name ?? 'this item'} can still be returned`, {
          field: `lines.${index}.qty`,
          available: available.toFixed(3),
        });
      }
      return { source, qty };
    });
    const { taxed, totals } = await price(
      tx,
      picked.map(({ source, qty }) => ({
        itemSeq: source.itemSeq,
        itemId: source.itemId!,
        qty,
        unitPrice: new D(source.unitPrice),
        discountRate: new D(source.discountRate),
        taxTyCd: source.taxTyCd as TaxType,
        expiryDate: source.expiryDate,
      })),
    );
    const invcNo = await nextPurchaseInvcNo(tx, original.deviceId);
    const now = new Date();
    const purchase = await tx.purchase.create({
      data: {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        purchaseNo: String(invcNo),
        supplierName: original.supplierName,
        purchasedAt: now,
        deviceId: original.deviceId,
        warehouseId: original.warehouseId,
        invcNo,
        orgInvcNo: original.invcNo ?? 0,
        originalPurchaseId: original.id,
        registrationType: original.registrationType,
        receiptTypeCd: 'R',
        paymentTypeCd: original.paymentTypeCd,
        status: 'REFUNDED',
        supplierId: original.supplierId,
        spplrTin: original.spplrTin,
        spplrBhfId: original.spplrBhfId,
        spplrInvcNo: original.spplrInvcNo,
        purchaseCode: original.purchaseCode,
        remark: input.reason,
        createdById: ctx.userId,
        ...totalsData(totals),
        lines: {
          create: taxed.map(({ line, tax }) => {
            const source = original.lines.find((candidate) => candidate.itemSeq === line.itemSeq)!;
            return {
              itemSeq: line.itemSeq,
              itemId: line.itemId,
              spplrItemCd: source.spplrItemCd,
              spplrItemClsCd: source.spplrItemClsCd,
              spplrItemNm: source.spplrItemNm,
              pkgUnitCd: source.pkgUnitCd,
              pkg: d2(line.qty),
              qtyUnitCd: source.qtyUnitCd,
              qty: line.qty.toFixed(3),
              unitPrice: d2(line.unitPrice),
              supplyAmt: d2(tax.supplyAmt),
              discountRate: d2(line.discountRate),
              discountAmt: d2(tax.discountAmt),
              taxTyCd: tax.taxTyCd,
              taxableAmt: d2(tax.taxableAmt),
              taxAmt: d2(tax.taxAmt),
              totalAmt: d2(tax.totalAmt),
              expiryDate: source.expiryDate,
            };
          }),
        },
      },
      include: withLines,
    });
    const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { username: true, fullName: true } });
    await enqueue(tx, {
      deviceId: original.deviceId,
      endpoint: SAVE_PURCHASES_PATH,
      sourceType: PURCHASE_SOURCE_TYPE,
      sourceId: purchase.id,
      payload: savePurchasesBody(purchase, user, now, original) as unknown as Prisma.InputJsonValue,
    });
    const warehouse = await resolveWarehouse(tx, ctx.branchId, original.warehouseId);
    await ledger.post(tx, {
      branchId: ctx.branchId,
      deviceId: original.deviceId,
      warehouseId: warehouse.id,
      sarTyCd: '12',
      registrationType: 'M',
      occurredAt: now,
      sourceType: 'PURCHASE',
      sourceId: purchase.id,
      custTin: original.spplrTin,
      custNm: original.supplierName.slice(0, 60),
      custBhfId: original.spplrBhfId,
      orgSarNo: null,
      remark: input.reason,
      allowNegative: false,
      userId: ctx.userId,
      lines: purchase.lines.map((line) => ({ itemId: line.itemId!, qty: line.qty.toString(), unitPrice: line.unitPrice.toString() })),
    });
    // CMSR-42: returning goods bought on credit reduces what we still owe for that purchase (never below 0).
    if (original.openBalance.greaterThan(0)) {
      const reduce = D.min(original.openBalance.toString(), purchase.totalAmount.toString());
      await tx.purchase.update({ where: { id: original.id }, data: { openBalance: new D(original.openBalance.toString()).minus(reduce).toFixed(2) } });
    }
    await accountingHook.postPurchase(tx, purchase.id);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'Purchase',
      entityId: purchase.id,
      after: { invcNo, returnOf: original.invcNo, totAmt: d2(totals.totAmt), lines: purchase.lines.map((line) => ({ itemSeq: line.itemSeq, qty: line.qty.toFixed(3) })) },
      reason: input.reason,
      ip: ctx.ip,
    });
    return purchase.id;
  });
  return getPurchase(id, ctx);
}

/** Quantity already returned per original itemSeq (returns keep the original's itemSeq). */
async function returnedQtyBySeq(db: Tx | typeof prisma, originalId: string): Promise<Map<number, Prisma.Decimal>> {
  const lines = await db.purchaseLine.findMany({ where: { purchase: { originalPurchaseId: originalId, receiptTypeCd: 'R' } }, select: { itemSeq: true, qty: true } });
  const totals = new Map<number, Prisma.Decimal>();
  for (const line of lines) totals.set(line.itemSeq, (totals.get(line.itemSeq) ?? new D(0)).plus(line.qty));
  return totals;
}

function toRow(purchase: Prisma.PurchaseGetPayload<object>): PurchaseRowDto {
  return {
    id: purchase.id,
    invcNo: purchase.invcNo,
    receiptTypeCd: purchase.receiptTypeCd === 'R' ? 'R' : 'P',
    registrationType: purchase.registrationType === 'A' ? 'A' : 'M',
    status: purchase.status,
    supplierId: purchase.supplierId,
    supplierName: purchase.supplierName,
    spplrTin: purchase.spplrTin,
    spplrInvcNo: purchase.spplrInvcNo === null ? null : Number(purchase.spplrInvcNo),
    purchaseDate: toKigaliIsoDate(purchase.purchasedAt),
    totalAmount: purchase.totalAmount.toFixed(2),
    totTaxAmt: purchase.totTaxAmt.toFixed(2),
    syncStatus: purchase.syncStatus,
    syncError: purchase.syncError,
    orgInvcNo: purchase.orgInvcNo,
    originalPurchaseId: purchase.originalPurchaseId,
  };
}

export async function listPurchases(query: ListPurchasesQuery, ctx: Pick<PurchaseContext, 'companyId' | 'branchId'>): Promise<PurchaseListDto> {
  const where: Prisma.PurchaseWhereInput = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    invcNo: { not: null },
    ...(query.kind ? { receiptTypeCd: query.kind === 'return' ? 'R' : 'P' } : {}),
    ...(query.from || query.to ? { purchasedAt: { ...(query.from ? { gte: kigaliDayStart(query.from) } : {}), ...(query.to ? { lt: kigaliDayStart(addDaysIso(query.to, 1)) } : {}) } } : {}),
  };
  if (query.q) {
    const number = Number(query.q);
    where.OR = [
      { supplierName: { contains: query.q, mode: 'insensitive' } },
      { spplrTin: { contains: query.q } },
      ...(Number.isSafeInteger(number) && number > 0 ? [...(number <= 2_147_483_647 ? [{ invcNo: number }] : []), { spplrInvcNo: number }] : []),
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.purchase.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.purchase.count({ where }),
  ]);
  return { data: rows.map(toRow), page: query.page, pageSize: query.pageSize, total };
}

export async function getPurchase(id: string, ctx: Pick<PurchaseContext, 'companyId' | 'branchId'>): Promise<PurchaseDetailDto> {
  const purchase = await prisma.purchase.findFirst({ where: { id, companyId: ctx.companyId, branchId: ctx.branchId }, include: withLines });
  if (!purchase) throw new AppError(404, 'PURCHASE_NOT_FOUND', 'Purchase not found');
  const returnable = purchase.receiptTypeCd === 'P' && purchase.status === 'APPROVED' ? await returnedQtyBySeq(prisma, purchase.id) : null;
  return {
    ...toRow(purchase),
    paymentTypeCd: purchase.paymentTypeCd,
    purchaseCode: purchase.purchaseCode,
    remark: purchase.remark,
    lines: purchase.lines.map((line) => ({
      itemSeq: line.itemSeq,
      itemId: line.itemId,
      itemCd: line.item?.itemCd ?? line.spplrItemCd,
      itemName: line.item?.name ?? line.spplrItemNm ?? '',
      qty: line.qty.toFixed(3),
      unitPrice: line.unitPrice.toFixed(2),
      discountRate: line.discountRate.toFixed(2),
      taxTyCd: line.taxTyCd,
      taxableAmt: line.taxableAmt.toFixed(2),
      taxAmt: line.taxAmt.toFixed(2),
      totalAmt: line.totalAmt.toFixed(2),
      returnableQty: returnable ? new D(line.qty).minus(returnable.get(line.itemSeq) ?? 0).toFixed(3) : null,
    })),
  };
}
