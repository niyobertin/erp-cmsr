import { INITIAL_LAST_REQ_DT, COMPANY_SYNC_KINDS, companySyncKey, describeVsdcResult, type CompanySyncResultDto, type CompanySyncStateDto } from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany } from '../../lib/tenant.js';
import { runOnDevice, type RraDataContext } from './device.js';
import { syncBranchesFromRra } from './rraData.sync.js';

/** Brings the company's branch list in step with RRA's (/branches/selectBranches). */
export async function syncFromRra(ctx: RraDataContext): Promise<CompanySyncResultDto> {
  const companyId = requireCompany(ctx);
  return runOnDevice('branches', companyId, ctx, (db, vsdc, device) =>
    syncBranchesFromRra(db, vsdc, { companyId, tin: device.tin, userId: ctx.userId, ip: ctx.ip }),
  );
}

/** Sync state of the company's notices and branch list (Branches page badge, RRA data page). */
export async function listCompanySyncStates(ctx: { companyId: string | null }): Promise<CompanySyncStateDto[]> {
  const companyId = companyFilter(ctx);
  const rows = await prisma.syncState.findMany({ where: { kind: { in: COMPANY_SYNC_KINDS.map((kind) => companySyncKey(kind, companyId)) } } });
  return COMPANY_SYNC_KINDS.map((kind) => {
    const row = rows.find((candidate) => candidate.kind === companySyncKey(kind, companyId));
    return {
      kind,
      lastReqDt: row?.lastReqDt ?? INITIAL_LAST_REQ_DT,
      lastSyncAt: row?.lastSyncAt?.toISOString() ?? null,
      lastResultCd: row?.lastResultCd ?? null,
      lastResultMsg: row?.lastResultCd ? describeVsdcResult(row.lastResultCd, row.lastResultMsg).message : null,
    };
  });
}
