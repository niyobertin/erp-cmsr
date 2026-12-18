/**
 * RRA master-data sync (CMSR-25 codes, CMSR-26 item classifications; AGENTS.md §5.9).
 *
 * Used by the API (POST /rra/sync/*) and the worker (daily / weekly jobs, after device initialization),
 * so this file takes its PrismaClient and VSDC caller as arguments and never reads the app config.
 *
 * Pattern for both kinds: read SyncState.lastReqDt → call the VSDC with no DB transaction open → on
 * 000 save the rows → on 000 / 001 move lastReqDt to the time the request started (so nothing changed
 * during the call is missed). Any other result keeps lastReqDt and records the result code.
 */
import { requireTin } from '../../lib/tin.js';
import { Prisma, type PrismaClient } from '@prisma/client';
import {
  CODE_CLASSES,
  INITIAL_LAST_REQ_DT,
  describeVsdcResult,
  isVsdcSuccess,
  toVsdcDateTime,
  type SyncKind,
  type SyncResultDto,
} from '@cmsr/shared';
import type { VsdcResponse } from '@cmsr/vsdc-types';
import { z } from 'zod';
import * as auditService from '../../lib/auditService.js';

/** The part of VsdcClient the sync needs (lets tests pass a fake). */
export interface VsdcCaller {
  call<T = unknown>(endpoint: string, body: Record<string, unknown>): Promise<VsdcResponse<T>>;
}

export type SyncOptions = { now?: () => Date; userId?: string; ip?: string };

/** Rows per INSERT … ON CONFLICT statement for item classes (CMSR-26). */
export const ITEM_CLASS_CHUNK = 1000;

const yn = z
  .string()
  .nullish()
  .transform((value) => (value == null ? null : value.trim().toUpperCase() === 'Y'));
const text = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (value == null ? null : String(value).trim() || null));

const codeSchema = z.object({
  cd: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  cdNm: text,
  cdDesc: text,
  useYn: yn,
  srtOrd: z.coerce.number().int().nullish(),
  userDfnCd1: text,
  userDfnCd2: text,
  userDfnCd3: text,
});
const codeClassSchema = z.object({
  cdCls: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  cdClsNm: text,
  cdClsDesc: text,
  useYn: yn,
  userDfnNm1: text,
  userDfnNm2: text,
  userDfnNm3: text,
  dtlList: z.array(codeSchema).nullish(),
});
const codesDataSchema = z.object({ clsList: z.array(codeClassSchema).nullish() }).nullish();

const itemClassSchema = z.object({
  itemClsCd: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
  itemClsNm: z.string().transform((value) => value.trim()),
  itemClsLvl: z.coerce.number().int(),
  taxTyCd: text,
  mjrTgYn: yn,
  useYn: yn,
});
const itemClassesDataSchema = z.object({ itemClsList: z.array(z.unknown()).nullish() }).nullish();

export async function readLastReqDt(db: PrismaClient, kind: SyncKind): Promise<string> {
  const state = await db.syncState.findUnique({ where: { kind } });
  return state?.lastReqDt ?? INITIAL_LAST_REQ_DT;
}

type Persist = (tx: Prisma.TransactionClient) => Promise<{ upserted: number; taxRatesUpdated?: number }>;

/** Shared skeleton: VSDC call outside any transaction, then one transaction for rows + SyncState + audit. */
async function runSync(
  db: PrismaClient,
  vsdc: VsdcCaller,
  kind: SyncKind,
  endpoint: string,
  persist: (data: unknown) => Persist | null,
  options: SyncOptions,
): Promise<SyncResultDto> {
  const now = options.now ?? (() => new Date());
  const lastReqDt = await readLastReqDt(db, kind);
  const startedAt = toVsdcDateTime(now());
  const response = await vsdc.call(endpoint, { lastReqDt });
  const info = describeVsdcResult(response.resultCd, response.resultMsg);
  const success = isVsdcSuccess(response.resultCd);
  const save = response.resultCd === '000' ? persist(response.data) : null;
  const newReqDt = success ? startedAt : lastReqDt;

  const counts = await db.$transaction(
    async (tx) => {
      const result = save ? await save(tx) : { upserted: 0 };
      await tx.syncState.upsert({
        where: { kind },
        create: { kind, lastReqDt: newReqDt, lastSyncAt: success ? now() : null, lastResultCd: info.code, lastResultMsg: response.resultMsg || null },
        update: {
          ...(success ? { lastReqDt: newReqDt, lastSyncAt: now() } : {}),
          lastResultCd: info.code,
          lastResultMsg: response.resultMsg || null,
        },
      });
      await auditService.record(tx, {
        userId: options.userId,
        action: 'UPDATE',
        entity: 'SyncState',
        entityId: kind,
        before: { lastReqDt },
        after: { lastReqDt: newReqDt, resultCd: info.code, upserted: result.upserted, taxRatesUpdated: result.taxRatesUpdated },
        ip: options.ip,
      });
      return result;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );

  return { kind, resultCd: info.code, message: info.message, lastReqDt: newReqDt, ...counts };
}

/* ---------- Codes (CMSR-25) ---------- */

export async function syncCodes(db: PrismaClient, vsdc: VsdcCaller, options: SyncOptions = {}): Promise<SyncResultDto> {
  return runSync(
    db,
    vsdc,
    'codes',
    '/code/selectCodes',
    (data) => {
      const parsed = codesDataSchema.parse(data);
      const classes = parsed?.clsList ?? [];
      return async (tx) => {
        let upserted = 0;
        let taxRatesUpdated = 0;
        for (const cls of classes) {
          const classData = {
            name: cls.cdClsNm ?? cls.cdCls,
            description: cls.cdClsDesc,
            userDfnNm1: cls.userDfnNm1,
            userDfnNm2: cls.userDfnNm2,
            userDfnNm3: cls.userDfnNm3,
            active: cls.useYn ?? true,
          };
          await tx.codeClass.upsert({ where: { cls: cls.cdCls }, create: { cls: cls.cdCls, ...classData }, update: classData });
          upserted += 1;
          for (const code of cls.dtlList ?? []) {
            const codeData = {
              name: code.cdNm ?? code.cd,
              description: code.cdDesc,
              sortOrder: code.srtOrd ?? 0,
              userDfnCd1: code.userDfnCd1,
              userDfnCd2: code.userDfnCd2,
              userDfnCd3: code.userDfnCd3,
              active: code.useYn ?? true,
            };
            await tx.code.upsert({
              where: { cls_cd: { cls: cls.cdCls, cd: code.cd } },
              create: { cls: cls.cdCls, cd: code.cd, ...codeData },
              update: codeData,
            });
            upserted += 1;
            if (cls.cdCls === CODE_CLASSES.TAX_TYPE && (await upsertTaxRate(tx, code.cd, codeData))) taxRatesUpdated += 1;
          }
        }
        return { upserted, taxRatesUpdated };
      };
    },
    options,
  );
}

/**
 * Class 04 → TaxRate (AGENTS.md §5.6): rate = userDfnCd1. A code that is not one letter, or whose rate
 * is not a number between 0 and 100, is kept in Code but never reaches TaxRate.
 */
async function upsertTaxRate(
  tx: Prisma.TransactionClient,
  cd: string,
  code: { name: string; sortOrder: number; userDfnCd1: string | null; active: boolean },
): Promise<boolean> {
  if (!/^[A-Z]$/.test(cd) || code.userDfnCd1 == null || !/^\d{1,3}(\.\d{1,2})?$/.test(code.userDfnCd1)) return false;
  const rate = new Prisma.Decimal(code.userDfnCd1);
  if (rate.gt(100)) return false;
  const data = { name: code.name, rate, sortOrder: code.sortOrder, active: code.active, source: 'RRA' };
  await tx.taxRate.upsert({ where: { code: cd }, create: { code: cd, ...data }, update: data });
  return true;
}

/* ---------- Item classifications (CMSR-26) ---------- */

type ItemClassRow = { code: string; name: string; level: number; taxTyCd: string | null; majorTarget: boolean | null; active: boolean };

export async function syncItemClasses(db: PrismaClient, vsdc: VsdcCaller, options: SyncOptions = {}): Promise<SyncResultDto> {
  return runSync(
    db,
    vsdc,
    'itemClasses',
    '/itemClass/selectItemsClass',
    (data) => {
      const list = itemClassesDataSchema.parse(data)?.itemClsList ?? [];
      const rows = new Map<string, ItemClassRow>();
      for (const raw of list) {
        const parsed = itemClassSchema.safeParse(raw);
        // Skip malformed rows rather than failing the whole download; the code is the primary key.
        if (!parsed.success || !/^\d{1,10}$/.test(parsed.data.itemClsCd) || !parsed.data.itemClsNm) continue;
        const row = parsed.data;
        rows.set(row.itemClsCd, {
          code: row.itemClsCd,
          name: row.itemClsNm,
          level: row.itemClsLvl,
          taxTyCd: row.taxTyCd,
          majorTarget: row.mjrTgYn,
          active: row.useYn ?? true,
        });
      }
      const all = [...rows.values()];
      return async (tx) => {
        for (let start = 0; start < all.length; start += ITEM_CLASS_CHUNK) await upsertItemClasses(tx, all.slice(start, start + ITEM_CLASS_CHUNK));
        return { upserted: all.length };
      };
    },
    options,
  );
}

/** One parameterised INSERT … ON CONFLICT for up to ITEM_CLASS_CHUNK rows (arrays bound with unnest). */
export async function upsertItemClasses(tx: Prisma.TransactionClient | PrismaClient, rows: ItemClassRow[]): Promise<void> {
  if (rows.length === 0) return;
  await tx.$executeRaw`
    INSERT INTO "ItemClass" ("code", "name", "level", "taxTyCd", "majorTarget", "active", "updatedAt")
    SELECT code, name, level, "taxTyCd", "majorTarget", active, now()
    FROM unnest(
      ${rows.map((row) => row.code)}::varchar[],
      ${rows.map((row) => row.name)}::text[],
      ${rows.map((row) => row.level)}::int[],
      ${rows.map((row) => row.taxTyCd)}::varchar[],
      ${rows.map((row) => row.majorTarget)}::boolean[],
      ${rows.map((row) => row.active)}::boolean[]
    ) AS incoming(code, name, level, "taxTyCd", "majorTarget", active)
    ON CONFLICT ("code") DO UPDATE SET
      "name" = EXCLUDED."name",
      "level" = EXCLUDED."level",
      "taxTyCd" = EXCLUDED."taxTyCd",
      "majorTarget" = EXCLUDED."majorTarget",
      "active" = EXCLUDED."active",
      "updatedAt" = now()`;
}

/* ---------- Device → VSDC caller ---------- */

export type SyncDevice = { id: string; vsdcBaseUrl: string; tin: string; bhfId: string };

/** An initialized, active device; prefers the given branch, then any branch of the company (or any). */
export async function findSyncDevice(db: PrismaClient, filter: { companyId?: string; branchId?: string; deviceId?: string } = {}): Promise<SyncDevice | null> {
  const base = {
    active: true,
    initializedAt: { not: null },
    branch: { active: true, ...(filter.companyId ? { companyId: filter.companyId } : {}) },
  } satisfies Prisma.DeviceWhereInput;
  const select = { id: true, vsdcBaseUrl: true, branch: { select: { bhfId: true, company: { select: { tin: true } } } } } as const;
  const candidates: Prisma.DeviceWhereInput[] = [
    ...(filter.deviceId ? [{ ...base, id: filter.deviceId }] : []),
    ...(filter.branchId ? [{ ...base, branchId: filter.branchId }] : []),
    ...(filter.deviceId ? [] : [base]),
  ];
  for (const where of candidates) {
    const device = await db.device.findFirst({ where, select, orderBy: { initializedAt: 'asc' } });
    if (device) return { id: device.id, vsdcBaseUrl: device.vsdcBaseUrl, tin: requireTin(device.branch.company.tin), bhfId: device.branch.bhfId };
  }
  return null;
}
