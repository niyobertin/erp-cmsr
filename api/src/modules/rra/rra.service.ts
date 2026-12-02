import { SYNC_KINDS, describeVsdcResult, isVsdcSuccess, type SyncKind, type SyncResultDto, type SyncStateDto, INITIAL_LAST_REQ_DT } from '@cmsr/shared';
import { config } from '../../lib/config.js';
import { AppError, vsdcResultError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, type TenantContext } from '../../lib/tenant.js';
import { VsdcClient, VsdcUnavailableError } from '../../lib/vsdc/client.js';
import { findSyncDevice, syncCodes, syncItemClasses, type SyncDevice } from './rra.sync.js';

export type RraContext = TenantContext & { branchId?: string };

export function clientFor(device: SyncDevice): VsdcClient {
  return new VsdcClient({ baseUrl: device.vsdcBaseUrl, tin: device.tin, bhfId: device.bhfId, timeoutMs: config.VSDC_TIMEOUT_MS, retries: 0 });
}

/**
 * Runs a sync now through the caller's company's initialized device (active branch first).
 * 000 / 001 → 200 with the counts; another result → its mapped error (lastReqDt unchanged);
 * no answer → 503 VSDC_UNAVAILABLE.
 */
export async function syncNow(kind: SyncKind, ctx: RraContext): Promise<SyncResultDto> {
  const companyId = requireCompany(ctx);
  const device = await findSyncDevice(prisma, { companyId, branchId: ctx.branchId });
  if (!device) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Initialize a VSDC device first: RRA data is downloaded through it');
  const run = kind === 'codes' ? syncCodes : syncItemClasses;
  let result: SyncResultDto;
  try {
    result = await run(prisma, clientFor(device), { userId: ctx.userId, ip: ctx.ip });
  } catch (error) {
    if (error instanceof VsdcUnavailableError) throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Try again in a moment.');
    throw error;
  }
  if (!isVsdcSuccess(result.resultCd)) {
    const state = await prisma.syncState.findUnique({ where: { kind } });
    throw vsdcResultError(result.resultCd, state?.lastResultMsg);
  }
  return result;
}

export async function listSyncStates(): Promise<SyncStateDto[]> {
  const rows = await prisma.syncState.findMany({ where: { kind: { in: [...SYNC_KINDS] } } });
  return SYNC_KINDS.map((kind) => {
    const row = rows.find((candidate) => candidate.kind === kind);
    return {
      kind,
      lastReqDt: row?.lastReqDt ?? INITIAL_LAST_REQ_DT,
      lastSyncAt: row?.lastSyncAt?.toISOString() ?? null,
      lastResultCd: row?.lastResultCd ?? null,
      lastResultMsg: row?.lastResultCd ? describeVsdcResult(row.lastResultCd, row.lastResultMsg).message : null,
    };
  });
}

export async function listCodeClasses() {
  const rows = await prisma.codeClass.findMany({ orderBy: { cls: 'asc' }, include: { _count: { select: { codes: true } } } });
  return rows.map((row) => ({ cls: row.cls, name: row.name, description: row.description, active: row.active, codeCount: row._count.codes }));
}
