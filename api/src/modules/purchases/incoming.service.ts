/**
 * RRA incoming purchases inbox (CMSR-62, RRA #70, #71, #74, test T22).
 *
 *  - sync: POST /trnsPurchase/selectTrnsPurchaseSales with the branch's lastReqDt (SyncState
 *    `purchases:<branchId>`). Each saleList row becomes one RraIncomingPurchase; a supplier invoice already
 *    received is ignored (unique branch + supplier TIN + branch + invoice number).
 *  - accept (one transaction): supplier found or created by TIN → every line mapped to one of our items
 *    (stored supplier mapping or the one chosen now, which is then remembered) → Purchase APPROVED with the
 *    device's next purchase number → outbox savePurchases → stock in 02 at the purchase cost (excluding
 *    VAT), which moves the weighted average and queues saveStockItems + saveStockMaster.
 *  - reject: Purchase CANCELLED (no stock) and savePurchases with pchsSttsCd 04 (Canceled, code class 11).
 *    ASSUMPTION to confirm with RRA (the issue says so): the status code for a refused purchase, and that
 *    unmapped lines are reported with the supplier's item codes.
 */
import { logger } from '../../lib/logger.js';
import { accountingHook } from '../accounting/accounting.hooks.js';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  INITIAL_LAST_REQ_DT,
  describeVsdcResult,
  isVsdcSuccess,
  toKigaliIsoDate,
  toVsdcDate,
  toVsdcDateTime,
  type AcceptIncomingPurchase,
  type IncomingPurchaseDetailDto,
  type IncomingPurchaseListDto,
  type IncomingPurchaseRowDto,
  type IncomingPurchaseSyncDto,
  type ListIncomingPurchasesQuery,
  type RejectIncomingPurchase,
} from '@cmsr/shared';
import { round2 } from '@cmsr/tax-engine';
import { z } from 'zod';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import { prisma } from '../../lib/prisma.js';
import type { VsdcCaller } from '../rra/rra.sync.js';
import * as ledger from '../stock/stockLedger.service.js';
import { resolveWarehouse } from '../stock/warehouses.service.js';
import * as itemMap from '../suppliers/itemMap.service.js';
import { findOrCreateByTin } from '../suppliers/suppliers.service.js';
import { returnedQtyBySeq } from './returns.js';
import { PURCHASE_SOURCE_TYPE, SAVE_PURCHASES_PATH } from './purchases.onSent.js';

type Tx = Prisma.TransactionClient;
export type PurchaseContext = { userId: string; companyId: string; branchId: string; ip?: string };

export const SELECT_PURCHASE_SALES_PATH = '/trnsPurchase/selectTrnsPurchaseSales';
const syncKey = (branchId: string) => `purchases:${branchId}`;

const num = z.coerce.number();
const text = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (value == null ? null : String(value).trim() || null));

const saleItemSchema = z.object({
  itemSeq: z.coerce.number().int().positive(),
  itemCd: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  itemClsCd: text,
  itemNm: z.string().transform((value) => value.trim()),
  bcd: text,
  pkgUnitCd: text,
  pkg: num.nullish(),
  qtyUnitCd: text,
  qty: num,
  prc: num,
  splyAmt: num.nullish(),
  dcRt: num.nullish(),
  dcAmt: num.nullish(),
  taxTyCd: z.enum(['A', 'B', 'C', 'D']),
  taxblAmt: num,
  taxAmt: num,
  totAmt: num,
});
const saleSchema = z.object({
  spplrTin: z.string().regex(/^\d{9}$/),
  spplrNm: text,
  spplrBhfId: z.union([z.string(), z.number()]).transform((value) => String(value).padStart(2, '0')),
  spplrInvcNo: z.coerce.number().int().safe().positive(),
  prcOrdCd: text,
  spplrSdcId: text,
  rcptTyCd: text,
  pmtTyCd: text,
  cfmDt: text,
  salesDt: text,
  taxblAmtA: num.default(0),
  taxblAmtB: num.default(0),
  taxblAmtC: num.default(0),
  taxblAmtD: num.default(0),
  taxRtA: num.default(0),
  taxRtB: num.default(0),
  taxRtC: num.default(0),
  taxRtD: num.default(0),
  taxAmtA: num.default(0),
  taxAmtB: num.default(0),
  taxAmtC: num.default(0),
  taxAmtD: num.default(0),
  totTaxblAmt: num.default(0),
  totTaxAmt: num.default(0),
  totAmt: num,
  remark: text,
  itemList: z.array(saleItemSchema).min(1),
});
type IncomingSale = z.infer<typeof saleSchema>;

const isRefundSale = (sale: IncomingSale) => sale.rcptTyCd === 'R';

/** A refund is booked with positive figures and rcptTyCd R, whatever sign the supplier's system used. */
function readSale(raw: unknown) {
  const parsed = saleSchema.safeParse(raw);
  if (!parsed.success || !isRefundSale(parsed.data)) return parsed;
  const positive = <T extends Record<string, unknown>>(row: T) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'number' && key !== 'itemSeq' && key !== 'spplrInvcNo' ? Math.abs(value) : value])) as T;
  return { success: true as const, data: { ...positive(parsed.data), itemList: parsed.data.itemList.map(positive) } };
}

const d2 = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value).toFixed(2);
const vsdc2 = (value: Prisma.Decimal.Value) => Number(new Prisma.Decimal(value).toFixed(2));

/* ---------- sync ---------- */

/**
 * Pulls the purchases RRA holds for the branch. VSDC call with no transaction open; on 000 the rows are
 * stored, and on 000 / 001 lastReqDt moves to the time the request started.
 */
export async function syncIncomingPurchases(
  db: PrismaClient,
  vsdc: VsdcCaller,
  options: { companyId: string; branchId: string; userId?: string; ip?: string; now?: () => Date },
): Promise<IncomingPurchaseSyncDto> {
  const now = options.now ?? (() => new Date());
  const key = syncKey(options.branchId);
  const lastReqDt = (await db.syncState.findUnique({ where: { kind: key } }))?.lastReqDt ?? INITIAL_LAST_REQ_DT;
  const startedAt = toVsdcDateTime(now());
  const response = await vsdc.call<{ saleList?: unknown[] }>(SELECT_PURCHASE_SALES_PATH, { lastReqDt });
  const info = describeVsdcResult(response.resultCd, response.resultMsg);
  const success = isVsdcSuccess(response.resultCd);
  const rows = response.resultCd === '000' ? (response.data?.saleList ?? []) : [];
  // A row we cannot read keeps the request date where it was, so RRA sends it again; the readable ones are stored.
  const parsedRows = rows.map((raw) => ({ raw, parsed: readSale(raw) }));
  const unreadable = parsedRows.filter(({ parsed }) => !parsed.success).length;
  if (unreadable) logger.warn({ branchId: options.branchId, unreadable }, 'RRA purchases could not be read');
  const newReqDt = success && unreadable === 0 ? startedAt : lastReqDt;

  return db.$transaction(async (tx) => {
    let received = 0;
    let duplicates = 0;
    for (const { raw, parsed } of parsedRows) {
      if (!parsed.success) continue;
      const sale = parsed.data;
      const inserted = await tx.$executeRaw`
        INSERT INTO "RraIncomingPurchase" ("companyId", "branchId", "spplrTin", "spplrBhfId", "spplrInvcNo", "spplrNm", "salesDate", "totAmt", "payload")
        VALUES (${options.companyId}::uuid, ${options.branchId}::uuid, ${sale.spplrTin}, ${sale.spplrBhfId}, ${sale.spplrInvcNo},
                ${sale.spplrNm}, ${sale.salesDt}, ${d2(sale.totAmt)}::numeric, ${JSON.stringify(raw)}::jsonb)
        ON CONFLICT ("branchId", "spplrTin", "spplrBhfId", "spplrInvcNo") DO NOTHING`;
      if (inserted > 0) received += 1;
      else duplicates += 1;
    }
    await tx.syncState.upsert({
      where: { kind: key },
      create: { kind: key, lastReqDt: newReqDt, lastSyncAt: success ? now() : null, lastResultCd: info.code, lastResultMsg: response.resultMsg || null },
      update: { ...(success ? { lastReqDt: newReqDt, lastSyncAt: now() } : {}), lastResultCd: info.code, lastResultMsg: response.resultMsg || null },
    });
    await auditService.record(tx, {
      userId: options.userId,
      action: 'UPDATE',
      entity: 'SyncState',
      entityId: key,
      before: { lastReqDt },
      after: { lastReqDt: newReqDt, resultCd: info.code, received, duplicates, unreadable },
      ip: options.ip,
    });
    return { resultCd: info.code, message: info.message, received, duplicates, unreadable, lastReqDt: newReqDt };
  });
}

/* ---------- read ---------- */

type IncomingRow = Prisma.RraIncomingPurchaseGetPayload<{ include: { purchase: { select: { invcNo: true } } } }>;

function parseSale(payload: Prisma.JsonValue): IncomingSale {
  const parsed = readSale(payload);
  if (!parsed.success) throw new AppError(422, 'INCOMING_PURCHASE_UNREADABLE', 'This RRA purchase cannot be read');
  return parsed.data;
}

function toRow(row: IncomingRow): IncomingPurchaseRowDto {
  const sale = readSale(row.payload);
  return {
    id: row.id,
    spplrTin: row.spplrTin,
    spplrNm: row.spplrNm,
    spplrBhfId: row.spplrBhfId,
    spplrInvcNo: Number(row.spplrInvcNo),
    isRefund: sale.success && isRefundSale(sale.data),
    salesDate: row.salesDate,
    itemCount: sale.success ? sale.data.itemList.length : 0,
    totAmt: row.totAmt.toFixed(2),
    totTaxAmt: sale.success ? d2(sale.data.totTaxAmt) : '0.00',
    status: row.status,
    receivedAt: row.receivedAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    reason: row.reason,
    purchaseId: row.purchaseId,
    purchaseInvcNo: row.purchase?.invcNo ?? null,
  };
}

export async function listIncoming(query: ListIncomingPurchasesQuery, ctx: Pick<PurchaseContext, 'companyId' | 'branchId'>): Promise<IncomingPurchaseListDto> {
  const where: Prisma.RraIncomingPurchaseWhereInput = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    ...(query.status ? { status: query.status } : {}),
    // salesDate is kept as RRA sends it: yyyyMMdd.
    ...(query.from || query.to ? { salesDate: { ...(query.from ? { gte: query.from.replaceAll('-', '') } : {}), ...(query.to ? { lte: query.to.replaceAll('-', '') } : {}) } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.rraIncomingPurchase.findMany({
      where,
      include: { purchase: { select: { invcNo: true } } },
      orderBy: [{ receivedAt: 'desc' }, { spplrInvcNo: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.rraIncomingPurchase.count({ where }),
  ]);
  return { data: rows.map(toRow), page: query.page, pageSize: query.pageSize, total };
}

async function findIncoming(db: Tx | PrismaClient, id: string, ctx: Pick<PurchaseContext, 'companyId' | 'branchId'>): Promise<IncomingRow> {
  const row = await db.rraIncomingPurchase.findFirst({
    where: { id, companyId: ctx.companyId, branchId: ctx.branchId },
    include: { purchase: { select: { invcNo: true } } },
  });
  if (!row) throw new AppError(404, 'INCOMING_PURCHASE_NOT_FOUND', 'RRA purchase not found');
  return row;
}

export async function getIncoming(id: string, ctx: Pick<PurchaseContext, 'companyId' | 'branchId'>): Promise<IncomingPurchaseDetailDto> {
  const row = await findIncoming(prisma, id, ctx);
  const sale = parseSale(row.payload);
  const supplier = await prisma.supplier.findFirst({ where: { companyId: ctx.companyId, tin: row.spplrTin }, select: { id: true } });
  // Accepted / rejected purchases show the item each line was booked to; new ones the stored mapping.
  const booked = row.purchaseId
    ? new Map(
        (await prisma.purchaseLine.findMany({ where: { purchaseId: row.purchaseId }, select: { itemSeq: true, itemId: true } })).map((line) => [line.itemSeq, line.itemId]),
      )
    : null;
  const mapped = supplier
    ? new Map(
        (await prisma.supplierItemMap.findMany({ where: { supplierId: supplier.id, supplierItemCd: { in: sale.itemList.map((item) => item.itemCd) } } })).map((m) => [m.supplierItemCd, m.itemId]),
      )
    : new Map<string, string>();
  const itemIds = sale.itemList.map((item) => (booked ? booked.get(item.itemSeq) : mapped.get(item.itemCd))).filter((value): value is string => Boolean(value));
  const items = new Map(
    (await prisma.item.findMany({ where: { id: { in: itemIds }, companyId: ctx.companyId }, select: { id: true, itemCd: true, name: true } })).map((item) => [item.id, item]),
  );
  const candidates =
    supplier && isRefundSale(sale) && row.status === 'NEW'
      ? await prisma.purchase.findMany({
          where: { companyId: ctx.companyId, branchId: ctx.branchId, supplierId: supplier.id, receiptTypeCd: 'P', status: 'APPROVED', invcNo: { not: null } },
          orderBy: { purchasedAt: 'desc' },
          take: 100,
          select: { id: true, purchaseNo: true, spplrInvcNo: true, purchasedAt: true, totalAmount: true },
        })
      : [];
  return {
    ...toRow(row),
    originalCandidates: candidates.map((purchase) => ({
      id: purchase.id,
      purchaseNo: purchase.purchaseNo,
      spplrInvcNo: purchase.spplrInvcNo === null ? null : Number(purchase.spplrInvcNo),
      purchaseDate: toKigaliIsoDate(purchase.purchasedAt),
      totalAmount: purchase.totalAmount.toFixed(2),
    })),
    supplierId: supplier?.id ?? null,
    purchaseCode: sale.prcOrdCd ?? null,
    lines: sale.itemList.map((item) => {
      const itemId = booked ? booked.get(item.itemSeq) : mapped.get(item.itemCd);
      return {
        itemSeq: item.itemSeq,
        itemCd: item.itemCd,
        itemClsCd: item.itemClsCd,
        itemNm: item.itemNm,
        qty: new Prisma.Decimal(item.qty).toFixed(3),
        unitPrice: d2(item.prc),
        taxTyCd: item.taxTyCd,
        taxableAmt: d2(item.taxblAmt),
        taxAmt: d2(item.taxAmt),
        totAmt: d2(item.totAmt),
        mappedItem: itemId ? (items.get(itemId) ?? null) : null,
      };
    }),
  };
}

/* ---------- accept / reject ---------- */

/** Next gap-free purchase number of the device (Device.lastPchsInvcNo, continued from RRA at init). */
export async function nextPurchaseInvcNo(tx: Tx, deviceId: string): Promise<number> {
  const [row] = await tx.$queryRaw<{ lastPchsInvcNo: number }[]>`
    UPDATE "Device" SET "lastPchsInvcNo" = "lastPchsInvcNo" + 1 WHERE "id" = ${deviceId}::uuid RETURNING "lastPchsInvcNo"`;
  if (!row) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  return row.lastPchsInvcNo;
}

/** "2026-12-01 09:03:00" or "20261201090300" → "20261201090300" (null when unreadable). */
function vsdcDateTime(value: string | null): string | null {
  const digits = value?.replace(/\D/g, '') ?? '';
  return digits.length === 14 ? digits : null;
}

async function lockNew(tx: Tx, id: string, ctx: PurchaseContext): Promise<IncomingRow> {
  await tx.$queryRaw`SELECT "id" FROM "RraIncomingPurchase" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const row = await findIncoming(tx, id, ctx);
  if (row.status !== 'NEW') {
    throw new AppError(409, 'INCOMING_PURCHASE_DECIDED', `This RRA purchase was already ${row.status === 'ACCEPTED' ? 'accepted' : 'rejected'}`);
  }
  return row;
}

type BookedLine = { item: IncomingSale['itemList'][number]; /** Refunds: the original purchase's line number. */ bookedSeq?: number; ours: { id: string; itemCd: string; itemClsCd: string; name: string; barcode: string | null } | null };

/**
 * savePurchases body (without tin / bhfId, which the client adds), as the CMSR-62 issue sample. A supplier refund
 * is rcptTyCd R; accepted, it is status 05 (Refunded) with orgInvcNo = our original purchase number.
 */
function savePurchasesBody(input: {
  invcNo: number;
  sale: IncomingSale;
  lines: BookedLine[];
  status: '02' | '04';
  paymentTypeCd: string;
  now: Date;
  user: { username: string; fullName: string | null };
  orgInvcNo?: number;
}) {
  const { sale, now } = input;
  const refund = isRefundSale(sale);
  const user = input.user.fullName || input.user.username;
  return {
    invcNo: input.invcNo,
    orgInvcNo: input.orgInvcNo ?? 0,
    spplrTin: sale.spplrTin,
    spplrBhfId: sale.spplrBhfId,
    spplrNm: sale.spplrNm,
    spplrInvcNo: sale.spplrInvcNo,
    regTyCd: 'A',
    pchsTyCd: 'N',
    rcptTyCd: refund ? 'R' : 'P',
    pmtTyCd: input.paymentTypeCd,
    pchsSttsCd: refund && input.status === '02' ? '05' : input.status,
    cfmDt: vsdcDateTime(sale.cfmDt) ?? toVsdcDateTime(now),
    pchsDt: sale.salesDt && /^\d{8}$/.test(sale.salesDt) ? sale.salesDt : toVsdcDate(now),
    wrhsDt: input.status === '02' && !refund ? toVsdcDateTime(now) : '',
    cnclReqDt: '',
    cnclDt: input.status === '04' ? toVsdcDateTime(now) : '',
    rfdDt: refund && input.status === '02' ? toVsdcDateTime(now) : '',
    totItemCnt: sale.itemList.length,
    taxblAmtA: vsdc2(sale.taxblAmtA),
    taxblAmtB: vsdc2(sale.taxblAmtB),
    taxblAmtC: vsdc2(sale.taxblAmtC),
    taxblAmtD: vsdc2(sale.taxblAmtD),
    taxRtA: vsdc2(sale.taxRtA),
    taxRtB: vsdc2(sale.taxRtB),
    taxRtC: vsdc2(sale.taxRtC),
    taxRtD: vsdc2(sale.taxRtD),
    taxAmtA: vsdc2(sale.taxAmtA),
    taxAmtB: vsdc2(sale.taxAmtB),
    taxAmtC: vsdc2(sale.taxAmtC),
    taxAmtD: vsdc2(sale.taxAmtD),
    totTaxblAmt: vsdc2(sale.totTaxblAmt),
    totTaxAmt: vsdc2(sale.totTaxAmt),
    totAmt: vsdc2(sale.totAmt),
    remark: sale.remark,
    regrNm: user,
    regrId: input.user.username,
    modrNm: user,
    modrId: input.user.username,
    itemList: input.lines.map(({ item, ours }) => ({
      itemSeq: item.itemSeq,
      itemCd: ours?.itemCd ?? item.itemCd,
      itemClsCd: ours?.itemClsCd ?? item.itemClsCd,
      itemNm: ours?.name ?? item.itemNm,
      bcd: ours?.barcode ?? item.bcd ?? '',
      spplrItemClsCd: item.itemClsCd,
      spplrItemCd: item.itemCd,
      spplrItemNm: item.itemNm,
      pkgUnitCd: item.pkgUnitCd,
      pkg: vsdc2(item.pkg ?? 0),
      qtyUnitCd: item.qtyUnitCd,
      qty: vsdc2(item.qty),
      prc: vsdc2(item.prc),
      splyAmt: vsdc2(item.splyAmt ?? item.qty * item.prc),
      dcRt: vsdc2(item.dcRt ?? 0),
      dcAmt: vsdc2(item.dcAmt ?? 0),
      taxblAmt: vsdc2(item.taxblAmt),
      taxTyCd: item.taxTyCd,
      taxAmt: vsdc2(item.taxAmt),
      totAmt: vsdc2(item.totAmt),
      itemExprDt: null,
    })),
  };
}

function purchaseData(input: {
  ctx: PurchaseContext;
  row: IncomingRow;
  sale: IncomingSale;
  lines: BookedLine[];
  deviceId: string;
  warehouseId: string | null;
  invcNo: number;
  supplierId: string;
  status: 'APPROVED' | 'CANCELLED';
  paymentTypeCd: string;
  now: Date;
  original?: { id: string; invcNo: number | null };
}): Prisma.PurchaseUncheckedCreateInput {
  const { sale, now } = input;
  const refund = isRefundSale(sale);
  return {
    companyId: input.ctx.companyId,
    branchId: input.ctx.branchId,
    purchaseNo: String(input.invcNo),
    supplierName: sale.spplrNm ?? sale.spplrTin,
    totalAmount: d2(sale.totAmt),
    // CMSR-70: a credit purchase (payment type 02) is owed to the supplier until payments reduce it.
    openBalance: input.paymentTypeCd === '02' && !refund ? d2(sale.totAmt) : '0',
    purchasedAt: now,
    deviceId: input.deviceId,
    warehouseId: input.warehouseId,
    invcNo: input.invcNo,
    registrationType: 'A',
    receiptTypeCd: refund ? 'R' : 'P',
    paymentTypeCd: input.paymentTypeCd,
    status: refund && input.status === 'APPROVED' ? 'REFUNDED' : input.status,
    orgInvcNo: input.original?.invcNo ?? 0,
    originalPurchaseId: input.original?.id ?? null,
    supplierId: input.supplierId,
    spplrTin: sale.spplrTin,
    spplrBhfId: sale.spplrBhfId,
    spplrInvcNo: sale.spplrInvcNo,
    spplrSdcId: sale.spplrSdcId,
    purchaseCode: sale.prcOrdCd && /^[A-Za-z0-9]{1,6}$/.test(sale.prcOrdCd) ? sale.prcOrdCd : null,
    warehousedAt: input.status === 'APPROVED' && !refund ? now : null,
    taxblAmtA: d2(sale.taxblAmtA),
    taxblAmtB: d2(sale.taxblAmtB),
    taxblAmtC: d2(sale.taxblAmtC),
    taxblAmtD: d2(sale.taxblAmtD),
    taxRtA: d2(sale.taxRtA),
    taxRtB: d2(sale.taxRtB),
    taxRtC: d2(sale.taxRtC),
    taxRtD: d2(sale.taxRtD),
    taxAmtA: d2(sale.taxAmtA),
    taxAmtB: d2(sale.taxAmtB),
    taxAmtC: d2(sale.taxAmtC),
    taxAmtD: d2(sale.taxAmtD),
    totTaxblAmt: d2(sale.totTaxblAmt),
    totTaxAmt: d2(sale.totTaxAmt),
    remark: sale.remark,
    createdById: input.ctx.userId,
    lines: {
      create: input.lines.map(({ item, ours, bookedSeq }) => ({
        itemSeq: bookedSeq ?? item.itemSeq,
        itemId: ours?.id ?? null,
        spplrItemCd: item.itemCd.slice(0, 20),
        spplrItemClsCd: item.itemClsCd?.slice(0, 10) ?? null,
        spplrItemNm: item.itemNm.slice(0, 200),
        pkgUnitCd: item.pkgUnitCd,
        pkg: d2(item.pkg ?? 0),
        qtyUnitCd: item.qtyUnitCd,
        qty: new Prisma.Decimal(item.qty).toFixed(3),
        unitPrice: d2(item.prc),
        supplyAmt: d2(item.splyAmt ?? item.qty * item.prc),
        discountRate: d2(item.dcRt ?? 0),
        discountAmt: d2(item.dcAmt ?? 0),
        taxTyCd: item.taxTyCd,
        taxableAmt: d2(item.taxblAmt),
        taxAmt: d2(item.taxAmt),
        totalAmt: d2(item.totAmt),
      })),
    },
  };
}

/**
 * The purchase a supplier refund returns goods from: this supplier's, approved, with enough of every refunded item
 * not yet returned. Locks it and gives each refund line that purchase's line number (manual returns count by it).
 */
async function returnedFrom(tx: Tx, input: { originalPurchaseId?: string; supplierId: string; lines: BookedLine[]; ctx: PurchaseContext }) {
  const { originalPurchaseId, ctx } = input;
  if (!originalPurchaseId) {
    throw new AppError(422, 'ORIGINAL_PURCHASE_REQUIRED', 'This is a refund from the supplier: choose the purchase it returns goods from', { field: 'originalPurchaseId' });
  }
  await tx.$queryRaw`SELECT "id" FROM "Purchase" WHERE "id" = ${originalPurchaseId}::uuid FOR UPDATE`;
  const original = await tx.purchase.findFirst({
    where: { id: originalPurchaseId, companyId: ctx.companyId, branchId: ctx.branchId, supplierId: input.supplierId, receiptTypeCd: 'P', status: 'APPROVED' },
    include: { lines: true },
  });
  if (!original) throw new AppError(422, 'ORIGINAL_PURCHASE_INVALID', 'Choose an approved purchase from this supplier', { field: 'originalPurchaseId' });
  const returned = await returnedQtyBySeq(tx, original.id);
  const used = new Set<number>();
  for (const line of input.lines) {
    const source = original.lines.find(
      (candidate) => candidate.itemId === line.ours?.id && !used.has(candidate.itemSeq) && new Prisma.Decimal(candidate.qty).minus(returned.get(candidate.itemSeq) ?? 0).greaterThanOrEqualTo(line.item.qty),
    );
    if (!source) {
      throw new AppError(422, 'RETURN_EXCEEDS_PURCHASED', `Purchase ${original.purchaseNo} does not have ${line.item.qty} of ${line.item.itemNm} left to return`, { field: 'originalPurchaseId' });
    }
    used.add(source.itemSeq);
    line.bookedSeq = source.itemSeq;
  }
  return original;
}

export async function acceptIncoming(id: string, input: AcceptIncomingPurchase, ctx: PurchaseContext): Promise<IncomingPurchaseDetailDto> {
  await prisma.$transaction(async (tx) => {
    const row = await lockNew(tx, id, ctx);
    const sale = parseSale(row.payload);
    const { supplier } = await findOrCreateByTin(tx, { companyId: ctx.companyId, tin: row.spplrTin, name: row.spplrNm ?? row.spplrTin, userId: ctx.userId });

    const chosen = new Map(input.lines.map((line) => [line.itemSeq, line.itemId]));
    const unknownSeq = [...chosen.keys()].filter((seq) => !sale.itemList.some((item) => item.itemSeq === seq));
    if (unknownSeq.length) throw new AppError(422, 'INCOMING_LINE_INVALID', 'Some lines are not on this purchase', { itemSeqs: unknownSeq });
    for (const item of sale.itemList) {
      const itemId = chosen.get(item.itemSeq);
      if (itemId) await itemMap.upsert(tx, { supplierId: supplier.id, companyId: ctx.companyId, supplierItemCd: item.itemCd, itemId });
    }
    const resolved = await Promise.all(sale.itemList.map(async (item) => [item, await itemMap.resolve(tx, supplier.id, item.itemCd)] as const));
    const missing = resolved.filter(([, itemId]) => !itemId).map(([item]) => item.itemSeq);
    if (missing.length) {
      throw new AppError(422, 'ITEM_MAPPING_REQUIRED', 'Choose one of your items for every line of this purchase', { itemSeqs: missing });
    }
    const ours = new Map(
      (
        await tx.item.findMany({
          where: { id: { in: resolved.map(([, itemId]) => itemId!) }, companyId: ctx.companyId },
          select: { id: true, itemCd: true, itemClsCd: true, name: true, barcode: true },
        })
      ).map((item) => [item.id, item]),
    );
    const lines: BookedLine[] = resolved.map(([item, itemId]) => ({ item, ours: ours.get(itemId!) ?? null }));
    const refund = isRefundSale(sale);
    const original = refund ? await returnedFrom(tx, { originalPurchaseId: input.originalPurchaseId, supplierId: supplier.id, lines, ctx }) : undefined;

    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    const warehouse = await resolveWarehouse(tx, ctx.branchId, input.warehouseId ?? original?.warehouseId ?? undefined);
    const invcNo = await nextPurchaseInvcNo(tx, deviceId);
    const now = new Date();
    const paymentTypeCd = sale.pmtTyCd && /^\d{2}$/.test(sale.pmtTyCd) ? sale.pmtTyCd : '01';
    const purchase = await tx.purchase.create({
      data: purchaseData({ ctx, row, sale, lines, deviceId, warehouseId: warehouse.id, invcNo, supplierId: supplier.id, status: 'APPROVED', paymentTypeCd, now, original }),
    });
    const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { username: true, fullName: true } });
    // savePurchases first, then the stock messages: the outbox sends a device's rows in order.
    await enqueue(tx, {
      deviceId,
      endpoint: SAVE_PURCHASES_PATH,
      sourceType: PURCHASE_SOURCE_TYPE,
      sourceId: purchase.id,
      payload: savePurchasesBody({ invcNo, sale, lines, status: '02', paymentTypeCd, now, user, orgInvcNo: original?.invcNo ?? 0 }) as unknown as Prisma.InputJsonValue,
    });
    if (original) {
      // Goods go back to the supplier: stock out 12 at the current average, never below zero.
      await ledger.post(tx, {
        branchId: ctx.branchId,
        deviceId,
        warehouseId: warehouse.id,
        sarTyCd: '12',
        registrationType: 'A',
        occurredAt: now,
        sourceType: 'PURCHASE',
        sourceId: purchase.id,
        custTin: sale.spplrTin,
        custNm: sale.spplrNm?.slice(0, 60) ?? null,
        custBhfId: sale.spplrBhfId,
        allowNegative: false,
        userId: ctx.userId,
        lines: lines.map(({ item, ours: our }) => ({ itemId: our!.id, qty: String(item.qty), unitPrice: String(item.prc) })),
      });
      // Returning goods bought on credit reduces what we still owe for that purchase (never below 0).
      const open = new Prisma.Decimal(original.openBalance.toString());
      if (open.greaterThan(0)) {
        await tx.purchase.update({ where: { id: original.id }, data: { openBalance: Prisma.Decimal.max(open.minus(d2(sale.totAmt)), 0).toFixed(2) } });
      }
    } else {
      await ledger.post(tx, {
        branchId: ctx.branchId,
        deviceId,
        warehouseId: warehouse.id,
        sarTyCd: '02',
        registrationType: 'A',
        occurredAt: now,
        sourceType: 'PURCHASE',
        sourceId: purchase.id,
        custTin: sale.spplrTin,
        custNm: sale.spplrNm?.slice(0, 60) ?? null,
        custBhfId: sale.spplrBhfId,
        userId: ctx.userId,
        // Stock enters at the purchase cost excluding VAT (the VAT is claimed back), which moves the average.
        lines: lines.map(({ item, ours: our }) => ({
          itemId: our!.id,
          qty: String(item.qty),
          unitPrice: String(item.prc),
          unitCost: round2(new Prisma.Decimal(item.taxblAmt).minus(item.taxAmt).dividedBy(item.qty)).toString(),
        })),
      });
    }
    await accountingHook.postPurchase(tx, purchase.id);
    await tx.rraIncomingPurchase.update({
      where: { id: row.id },
      data: { status: 'ACCEPTED', decidedAt: now, decidedById: ctx.userId, purchaseId: purchase.id },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'RraIncomingPurchase',
      entityId: row.id,
      before: { status: 'NEW' },
      after: { status: 'ACCEPTED', purchaseId: purchase.id, invcNo, spplrTin: sale.spplrTin, spplrInvcNo: sale.spplrInvcNo, totAmt: d2(sale.totAmt) },
      ip: ctx.ip,
    });
  });
  return getIncoming(id, ctx);
}

export async function rejectIncoming(id: string, input: RejectIncomingPurchase, ctx: PurchaseContext): Promise<IncomingPurchaseDetailDto> {
  await prisma.$transaction(async (tx) => {
    const row = await lockNew(tx, id, ctx);
    const sale = parseSale(row.payload);
    const { supplier } = await findOrCreateByTin(tx, { companyId: ctx.companyId, tin: row.spplrTin, name: row.spplrNm ?? row.spplrTin, userId: ctx.userId });
    const lines: BookedLine[] = [];
    for (const item of sale.itemList) {
      const itemId = await itemMap.resolve(tx, supplier.id, item.itemCd);
      const our = itemId
        ? await tx.item.findFirst({ where: { id: itemId, companyId: ctx.companyId }, select: { id: true, itemCd: true, itemClsCd: true, name: true, barcode: true } })
        : null;
      lines.push({ item, ours: our });
    }
    const deviceId = await ledger.branchStockDeviceId(tx, ctx.branchId);
    const invcNo = await nextPurchaseInvcNo(tx, deviceId);
    const now = new Date();
    const paymentTypeCd = sale.pmtTyCd && /^\d{2}$/.test(sale.pmtTyCd) ? sale.pmtTyCd : '01';
    const purchase = await tx.purchase.create({
      data: { ...purchaseData({ ctx, row, sale, lines, deviceId, warehouseId: null, invcNo, supplierId: supplier.id, status: 'CANCELLED', paymentTypeCd, now }), remark: input.reason },
    });
    const user = await tx.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { username: true, fullName: true } });
    await enqueue(tx, {
      deviceId,
      endpoint: SAVE_PURCHASES_PATH,
      sourceType: PURCHASE_SOURCE_TYPE,
      sourceId: purchase.id,
      payload: { ...savePurchasesBody({ invcNo, sale, lines, status: '04', paymentTypeCd, now, user }), remark: input.reason } as unknown as Prisma.InputJsonValue,
    });
    await tx.rraIncomingPurchase.update({
      where: { id: row.id },
      data: { status: 'REJECTED', decidedAt: now, decidedById: ctx.userId, reason: input.reason, purchaseId: purchase.id },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'RraIncomingPurchase',
      entityId: row.id,
      before: { status: 'NEW' },
      after: { status: 'REJECTED', purchaseId: purchase.id, invcNo, spplrTin: sale.spplrTin, spplrInvcNo: sale.spplrInvcNo },
      reason: input.reason,
      ip: ctx.ip,
    });
  });
  return getIncoming(id, ctx);
}
