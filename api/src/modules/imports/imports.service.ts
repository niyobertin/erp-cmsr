/**
 * Import declarations inbox (CMSR-66, RRA #66, #67, test T24).
 *
 *  - sync: POST /imports/selectImportItems with the branch's request date (SyncState `imports:<branchId>`). Rows are
 *    upserted by (company, taskCd, declaration date, item sequence) with every field mapped; a status 3 or 4 that was
 *    set here (CMSR-67) is never overwritten, and neither are mappedItemId / landedCost. On 000 / 001 the request date
 *    moves to the time the request started.
 *  - request-date rule: a manual date must be LATER than the last successful one, otherwise 422 REQUEST_DATE_TOO_OLD.
 */
import { Prisma, type PrismaClient } from '@prisma/client';
import { logger } from '../../lib/logger.js';
import {
  Decimal,
  IMPORT_STATUS_LABELS,
  INITIAL_LAST_REQ_DT,
  describeVsdcResult,
  isVsdcSuccess,
  toVsdcDateTime,
  type ImportItemDto,
  type ImportListDto,
  type ImportStatusCd,
  type ImportSyncDto,
  type ListImportsQuery,
} from '@cmsr/shared';
import { z } from 'zod';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { VsdcCaller } from '../rra/rra.sync.js';

export const SELECT_IMPORT_ITEMS_PATH = '/imports/selectImportItems';
const syncKey = (branchId: string) => `imports:${branchId}`;

const text = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (value == null ? null : String(value).trim() || null));
const dec = z.union([z.string(), z.number()]).nullish().transform((value) => (value == null || value === '' ? null : String(value)));

/** One declared item as the VSDC sends it. Rows that do not fit are skipped, never half stored. */
const importRowSchema = z.object({
  taskCd: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  dclDe: z.string().regex(/^\d{8}$/),
  itemSeq: z.coerce.number().int().positive(),
  dclNo: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  hsCd: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  itemNm: z.string().transform((value) => value.trim()),
  imptItemsttsCd: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  orgnNatCd: text,
  exptNatCd: text,
  pkg: dec,
  pkgUnitCd: text,
  qty: z.coerce.number(),
  qtyUnitCd: text,
  totWt: dec,
  netWt: dec,
  spplrNm: text,
  agntNm: text,
  invcFcurAmt: dec,
  invcFcurCd: text,
  invcFcurExcrt: dec,
});

const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const orNull = (value: string | null) => (value === null ? null : d2(value));

/** yyyyMMddHHmmss + 1 second, as wall-clock digits (no time zone involved). */
export function plusOneSecond(reqDt: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(reqDt);
  if (!m) return reqDt;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]) + 1));
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

export type ImportContext = { userId?: string; companyId: string; branchId: string; ip?: string };

/** Normalizes a request date to yyyyMMddHHmmss for comparison (14 digits compare as strings). */
export async function syncImports(
  db: PrismaClient,
  vsdc: VsdcCaller,
  options: ImportContext & { lastReqDt?: string; now?: () => Date },
): Promise<ImportSyncDto> {
  const now = options.now ?? (() => new Date());
  const key = syncKey(options.branchId);
  const state = await db.syncState.findUnique({ where: { kind: key } });
  const saved = state?.lastReqDt ?? INITIAL_LAST_REQ_DT;

  // A manual date has to move forward: asking RRA with an older date would repeat what was already received.
  if (options.lastReqDt && state && state.lastSyncAt && options.lastReqDt <= saved) {
    throw new AppError(422, 'REQUEST_DATE_TOO_OLD', `Request date must be later than ${saved}`, { lastReqDt: saved, field: 'lastReqDt' });
  }
  // The pull asks for everything after the saved date: one second later, so the last declaration is not sent again.
  const lastReqDt = options.lastReqDt ?? plusOneSecond(saved);
  const startedAt = toVsdcDateTime(now());
  const response = await vsdc.call<{ itemList?: unknown[] }>(SELECT_IMPORT_ITEMS_PATH, { lastReqDt });
  const info = describeVsdcResult(response.resultCd, response.resultMsg);
  const success = isVsdcSuccess(response.resultCd);
  const rows = response.resultCd === '000' ? (response.data?.itemList ?? []) : [];
  // The saved request date only moves when RRA actually sent something and all of it could be read: an empty
  // answer, or a row we cannot store, leaves it where it was so RRA sends those declarations again.
  const parsedRows = rows.map((raw) => importRowSchema.safeParse(raw));
  const unreadable = parsedRows.filter((parsed) => !parsed.success).length;
  if (unreadable) logger.warn({ branchId: options.branchId, unreadable }, 'RRA import rows could not be read');
  const newReqDt = success && rows.length > 0 && unreadable === 0 ? startedAt : saved;

  return db.$transaction(async (tx) => {
    let received = 0;
    let updated = 0;
    for (const parsed of parsedRows) {
      if (!parsed.success) continue;
      const row = parsed.data;
      const status = (['1', '2', '3', '4'] as const).includes(row.imptItemsttsCd as ImportStatusCd) ? row.imptItemsttsCd : '2';
      // xmax = 0 only for a row inserted by this statement; an upsert that updated it has a non-zero xmax.
      const result = await tx.$queryRaw<{ inserted: boolean }[]>`
        INSERT INTO "ImportItem" ("companyId", "branchId", "taskCd", "dclDe", "itemSeq", "dclNo", "hsCd", "itemName", "originCountry", "exportCountry",
          "pkg", "pkgUnitCd", "qty", "qtyUnitCd", "totalWeight", "netWeight", "supplierName", "agentName", "fcurAmount", "fcurCode", "fcurRate", "statusCd")
        VALUES (${options.companyId}::uuid, ${options.branchId}::uuid, ${row.taskCd}, ${row.dclDe}, ${row.itemSeq}, ${row.dclNo}, ${row.hsCd}, ${row.itemNm},
          ${row.orgnNatCd}, ${row.exptNatCd}, ${orNull(row.pkg)}::numeric, ${row.pkgUnitCd}, ${d2(row.qty)}::numeric, ${row.qtyUnitCd},
          ${orNull(row.totWt)}::numeric, ${orNull(row.netWt)}::numeric, ${row.spplrNm}, ${row.agntNm}, ${orNull(row.invcFcurAmt)}::numeric, ${row.invcFcurCd},
          ${orNull(row.invcFcurExcrt)}::numeric, ${status})
        ON CONFLICT ("companyId", "taskCd", "dclDe", "itemSeq") DO UPDATE SET
          "dclNo" = EXCLUDED."dclNo", "hsCd" = EXCLUDED."hsCd", "itemName" = EXCLUDED."itemName", "originCountry" = EXCLUDED."originCountry",
          "exportCountry" = EXCLUDED."exportCountry", "pkg" = EXCLUDED."pkg", "pkgUnitCd" = EXCLUDED."pkgUnitCd", "qty" = EXCLUDED."qty",
          "qtyUnitCd" = EXCLUDED."qtyUnitCd", "totalWeight" = EXCLUDED."totalWeight", "netWeight" = EXCLUDED."netWeight",
          "supplierName" = EXCLUDED."supplierName", "agentName" = EXCLUDED."agentName", "fcurAmount" = EXCLUDED."fcurAmount",
          "fcurCode" = EXCLUDED."fcurCode", "fcurRate" = EXCLUDED."fcurRate",
          "statusCd" = CASE WHEN "ImportItem"."statusCd" IN ('3', '4') THEN "ImportItem"."statusCd" ELSE EXCLUDED."statusCd" END,
          "updatedAt" = now()
        RETURNING (xmax = 0) AS inserted`;
      if (result[0]?.inserted) received += 1;
      else updated += 1;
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
      before: { lastReqDt: saved },
      after: { lastReqDt: newReqDt, resultCd: info.code, received, updated, unreadable, requested: lastReqDt },
      ip: options.ip,
    });
    return { resultCd: info.code, message: info.message, received, updated, unreadable, lastReqDt: newReqDt };
  });
}

/* ---------- read ---------- */

type Row = Prisma.ImportItemGetPayload<object>;
const s2 = (value: Prisma.Decimal | null) => (value === null ? null : value.toFixed(2));

export function toDto(row: Row): ImportItemDto {
  const rwf = row.fcurAmount !== null && row.fcurRate !== null ? new Decimal(row.fcurAmount.toString()).times(row.fcurRate.toString()) : null;
  const status = row.statusCd as ImportStatusCd;
  return {
    id: row.id,
    taskCd: row.taskCd,
    declarationDate: `${row.dclDe.slice(0, 4)}-${row.dclDe.slice(4, 6)}-${row.dclDe.slice(6, 8)}`,
    itemSeq: row.itemSeq,
    declarationNo: row.dclNo,
    hsCode: row.hsCd,
    itemName: row.itemName,
    originCountry: row.originCountry,
    exportCountry: row.exportCountry,
    pkg: s2(row.pkg),
    pkgUnitCd: row.pkgUnitCd,
    qty: row.qty.toFixed(2),
    qtyUnitCd: row.qtyUnitCd,
    totalWeight: s2(row.totalWeight),
    netWeight: s2(row.netWeight),
    supplierName: row.supplierName,
    agentName: row.agentName,
    fcurAmount: s2(row.fcurAmount),
    fcurCode: row.fcurCode,
    fcurRate: s2(row.fcurRate),
    rwfValue: rwf ? d2(rwf) : null,
    statusCd: status,
    statusLabel: IMPORT_STATUS_LABELS[status] ?? row.statusCd,
    mappedItemId: row.mappedItemId,
    landedCost: s2(row.landedCost),
    warehouseId: row.warehouseId,
    unitConversion: row.unitConversion === null ? null : row.unitConversion.toString(),
    remark: row.remark,
    syncStatus: row.syncStatus,
    syncError: row.syncError,
  };
}

export async function listImports(query: ListImportsQuery, ctx: { companyId: string; branchId: string }): Promise<ImportListDto> {
  const where: Prisma.ImportItemWhereInput = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    ...(query.status ? { statusCd: query.status } : {}),
    ...(query.from || query.to
      ? { dclDe: { ...(query.from ? { gte: query.from.replaceAll('-', '') } : {}), ...(query.to ? { lte: query.to.replaceAll('-', '') } : {}) } }
      : {}),
  };
  if (query.q) {
    const q = query.q.trim();
    where.OR = [
      { itemName: { contains: q, mode: 'insensitive' } },
      { dclNo: { contains: q, mode: 'insensitive' } },
      { hsCd: { contains: q } },
      { supplierName: { contains: q, mode: 'insensitive' } },
      { agentName: { contains: q, mode: 'insensitive' } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.importItem.findMany({ where, orderBy: [{ dclDe: 'desc' }, { taskCd: 'desc' }, { itemSeq: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.importItem.count({ where }),
  ]);
  return { data: rows.map(toDto), page: query.page, pageSize: query.pageSize, total };
}

export async function getImport(id: string, ctx: { companyId: string; branchId: string }): Promise<ImportItemDto> {
  const row = await prisma.importItem.findFirst({ where: { id, companyId: ctx.companyId, branchId: ctx.branchId } });
  if (!row) throw new AppError(404, 'IMPORT_NOT_FOUND', 'Import declaration not found');
  return toDto(row);
}
