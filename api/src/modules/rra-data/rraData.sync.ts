/**
 * RRA notices and branch list sync (CMSR-27, RRA #65, test T28; AGENTS.md §5.9).
 *
 * Used by the API (POST /rra/sync/notices, /rra/sync/branches) and by the worker's hourly job, so it
 * takes its PrismaClient and VSDC caller as arguments and never reads the app config.
 *
 * Both lists are requested with the company's TIN, so each company keeps its own SyncState row
 * (`notices:<companyId>`, `branches:<companyId>`). Same pattern as the codes sync: VSDC call with no DB
 * transaction open → on 000 save the rows → on 000 / 001 move lastReqDt to the time the request started.
 */
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  INITIAL_LAST_REQ_DT,
  RRA_BRANCH_OPEN,
  companySyncKey,
  describeVsdcResult,
  fromVsdcDateTime,
  isVsdcSuccess,
  toVsdcDateTime,
  type CompanySyncKind,
  type CompanySyncResultDto,
  type NoticeNewEvent,
} from '@cmsr/shared';
import { z } from 'zod';
import * as auditService from '../../lib/auditService.js';
import type { VsdcCaller } from '../rra/rra.sync.js';
import { ensureDefaultWarehouse } from '../stock/warehouses.default.js';

export type CompanySyncOptions = {
  companyId: string;
  now?: () => Date;
  userId?: string;
  ip?: string;
};

export type NoticeSyncOptions = CompanySyncOptions & {
  /** Called once per new notice after the transaction commits (socket "notice.new"). Errors are ignored. */
  onNewNotice?: (event: NoticeNewEvent) => Promise<void> | void;
};

const text = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => (value == null ? null : String(value).trim() || null));

const noticeSchema = z.object({
  noticeNo: z.coerce.number().int().min(0).max(2_147_483_647),
  title: z.string().transform((value) => value.trim()),
  cont: text,
  dtlUrl: text,
  regrNm: text,
  regDt: z.union([z.string(), z.number()]).transform((value) => String(value).trim()),
});
const noticesDataSchema = z.object({ noticeList: z.array(z.unknown()).nullish() }).nullish();

const branchSchema = z.object({
  tin: text,
  bhfId: z.union([z.string(), z.number()]).transform((value) => String(value).trim().padStart(2, '0')),
  bhfNm: text,
  bhfSttsCd: text,
  prvncNm: text,
  dstrtNm: text,
  sctrNm: text,
  locDesc: text,
  mgrNm: text,
  mgrTelNo: text,
  mgrEmail: text,
  hqYn: text,
});
const branchesDataSchema = z.object({ bhfList: z.array(z.unknown()).nullish() }).nullish();

type SaveResult = { upserted: number; created: number; mismatches?: number; details?: Record<string, unknown> };
type Persist = (tx: Prisma.TransactionClient) => Promise<SaveResult>;

export async function readCompanyLastReqDt(db: PrismaClient, kind: CompanySyncKind, companyId: string): Promise<string> {
  const state = await db.syncState.findUnique({ where: { kind: companySyncKey(kind, companyId) } });
  return state?.lastReqDt ?? INITIAL_LAST_REQ_DT;
}

/**
 * Shared skeleton. `persist` receives the response data on 000; `afterSuccess` runs inside the same
 * transaction on 000 and 001 (the branch sync uses it to flag branches RRA never listed).
 */
async function runCompanySync(
  db: PrismaClient,
  vsdc: VsdcCaller,
  kind: CompanySyncKind,
  endpoint: string,
  persist: (data: unknown) => Persist,
  options: CompanySyncOptions & { afterSuccess?: (tx: Prisma.TransactionClient) => Promise<number> },
): Promise<CompanySyncResultDto> {
  const now = options.now ?? (() => new Date());
  const key = companySyncKey(kind, options.companyId);
  const lastReqDt = await readCompanyLastReqDt(db, kind, options.companyId);
  const startedAt = toVsdcDateTime(now());
  const response = await vsdc.call(endpoint, { lastReqDt });
  const info = describeVsdcResult(response.resultCd, response.resultMsg);
  const success = isVsdcSuccess(response.resultCd);
  const save = response.resultCd === '000' ? persist(response.data) : null;
  const newReqDt = success ? startedAt : lastReqDt;

  const result = await db.$transaction(
    async (tx) => {
      const saved: SaveResult = save ? await save(tx) : { upserted: 0, created: 0 };
      if (success && options.afterSuccess) saved.mismatches = await options.afterSuccess(tx);
      await tx.syncState.upsert({
        where: { kind: key },
        create: { kind: key, lastReqDt: newReqDt, lastSyncAt: success ? now() : null, lastResultCd: info.code, lastResultMsg: response.resultMsg || null },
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
        entityId: key,
        before: { lastReqDt },
        after: { lastReqDt: newReqDt, resultCd: info.code, upserted: saved.upserted, created: saved.created, mismatches: saved.mismatches, ...saved.details },
        ip: options.ip,
      });
      return saved;
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  return {
    kind,
    resultCd: info.code,
    message: info.message,
    lastReqDt: newReqDt,
    upserted: result.upserted,
    created: result.created,
    ...(result.mismatches === undefined ? {} : { mismatches: result.mismatches }),
  };
}

/* ---------- Notices ---------- */

type NoticeRow = { noticeNo: number; title: string; content: string; detailUrl: string | null; registrarName: string | null; registeredAt: Date };

export function parseNotices(data: unknown): NoticeRow[] {
  const rows = new Map<number, NoticeRow>();
  for (const raw of noticesDataSchema.parse(data)?.noticeList ?? []) {
    const parsed = noticeSchema.safeParse(raw);
    // Skip malformed rows rather than failing the whole download.
    if (!parsed.success) continue;
    const registeredAt = fromVsdcDateTime(parsed.data.regDt);
    if (!registeredAt || !parsed.data.title) continue;
    rows.set(parsed.data.noticeNo, {
      noticeNo: parsed.data.noticeNo,
      title: parsed.data.title,
      content: parsed.data.cont ?? '',
      detailUrl: parsed.data.dtlUrl,
      registrarName: parsed.data.regrNm,
      registeredAt,
    });
  }
  return [...rows.values()];
}

/**
 * Upserts the company's notices by noticeNo (cont → content, dtlUrl → detailUrl, regDt → registeredAt).
 * A notice RRA sends again keeps its readAt. onNewNotice fires once per notice that did not exist.
 */
export async function syncNotices(db: PrismaClient, vsdc: VsdcCaller, options: NoticeSyncOptions): Promise<CompanySyncResultDto> {
  const { companyId } = options;
  const newNotices: NoticeNewEvent[] = [];
  const result = await runCompanySync(
    db,
    vsdc,
    'notices',
    '/notices/selectNotices',
    (data) => {
      const rows = parseNotices(data);
      return async (tx) => {
        const existing = new Set(
          (await tx.notice.findMany({ where: { companyId, noticeNo: { in: rows.map((row) => row.noticeNo) } }, select: { noticeNo: true } })).map(
            (row) => row.noticeNo,
          ),
        );
        for (const row of rows) {
          await tx.notice.upsert({ where: { companyId_noticeNo: { companyId, noticeNo: row.noticeNo } }, create: { companyId, ...row }, update: row });
          if (!existing.has(row.noticeNo)) newNotices.push({ companyId, noticeNo: row.noticeNo, title: row.title, registeredAt: row.registeredAt.toISOString() });
        }
        return { upserted: rows.length, created: newNotices.length, details: { newNoticeNos: newNotices.map((notice) => notice.noticeNo) } };
      };
    },
    options,
  );
  if (options.onNewNotice) {
    for (const event of newNotices) {
      try {
        await options.onNewNotice(event);
      } catch {
        // Realtime is best effort: the 5-minute poll of the unread count catches up.
      }
    }
  }
  return result;
}

/* ---------- Branches ---------- */

type RraBranch = z.output<typeof branchSchema>;

export function parseBranches(data: unknown, tin: string): RraBranch[] {
  const rows = new Map<string, RraBranch>();
  for (const raw of branchesDataSchema.parse(data)?.bhfList ?? []) {
    const parsed = branchSchema.safeParse(raw);
    if (!parsed.success || !/^\d{2}$/.test(parsed.data.bhfId)) continue;
    // Only this company's branches (the VSDC answers for the request TIN; guard anyway).
    if (parsed.data.tin && parsed.data.tin !== tin) continue;
    rows.set(parsed.data.bhfId, parsed.data);
  }
  return [...rows.values()];
}

const rraOpen = (row: RraBranch) => (row.bhfSttsCd ?? RRA_BRANCH_OPEN) === RRA_BRANCH_OPEN;
const rraHq = (row: RraBranch) => row.hqYn?.toUpperCase() === 'Y';

/** Fields RRA is the source of; a null from RRA keeps the local value. */
function rraFields(row: RraBranch) {
  const fields = {
    name: row.bhfNm,
    province: row.prvncNm,
    district: row.dstrtNm,
    sector: row.sctrNm,
    location: row.locDesc,
    managerName: row.mgrNm,
    managerTel: row.mgrTelNo,
    managerEmail: row.mgrEmail,
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null)) as Partial<Record<keyof typeof fields, string>>;
}

/**
 * Upserts Branch by (companyId, bhfId) from /branches/selectBranches. Local branches are never
 * deactivated automatically (AGENTS.md §5.14): a branch RRA reports as closed while it is active here, a
 * head-office flag that disagrees, or a local branch RRA has never listed is flagged rraMismatch for a
 * manager to resolve. A branch RRA reports that does not exist locally is created (active when open).
 */
export async function syncBranchesFromRra(db: PrismaClient, vsdc: VsdcCaller, options: CompanySyncOptions & { tin: string }): Promise<CompanySyncResultDto> {
  const { companyId } = options;
  const now = options.now ?? (() => new Date());
  return runCompanySync(
    db,
    vsdc,
    'branches',
    '/branches/selectBranches',
    (data) => {
      const rows = parseBranches(data, options.tin);
      return async (tx) => {
        const createdBhfIds: string[] = [];
        const at = now();
        for (const row of rows) {
          const local = await tx.branch.findUnique({ where: { companyId_bhfId: { companyId, bhfId: row.bhfId } } });
          if (!local) {
            const created = await tx.branch.create({
              data: {
                companyId,
                bhfId: row.bhfId,
                name: row.bhfNm ?? `Branch ${row.bhfId}`,
                ...rraFields(row),
                isHq: false,
                active: rraOpen(row),
                rraSyncedAt: at,
                rraStatusCode: row.bhfSttsCd,
                // A head office RRA lists under another bhfId cannot become a second HQ here.
                rraMismatch: rraHq(row),
              },
            });
            await ensureDefaultWarehouse(tx, created);
            createdBhfIds.push(row.bhfId);
            continue;
          }
          const mismatch = (local.active && !rraOpen(row)) || (row.hqYn != null && rraHq(row) !== local.isHq);
          await tx.branch.update({
            where: { id: local.id },
            data: { ...rraFields(row), rraSyncedAt: at, rraStatusCode: row.bhfSttsCd, rraMismatch: mismatch },
          });
        }
        return { upserted: rows.length, created: createdBhfIds.length, details: { bhfIds: rows.map((row) => row.bhfId), createdBhfIds } };
      };
    },
    {
      ...options,
      async afterSuccess(tx) {
        // A local branch RRA has never listed is not registered at RRA under this TIN.
        await tx.branch.updateMany({ where: { companyId, rraSyncedAt: null, rraMismatch: false }, data: { rraMismatch: true } });
        return tx.branch.count({ where: { companyId, rraMismatch: true } });
      },
    },
  );
}
