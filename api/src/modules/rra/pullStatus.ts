import { INITIAL_LAST_REQ_DT, type RraPullStatusDto } from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';

/** Where the pull of incoming purchases or import declarations stands for a branch. */
export async function pullStatus(kind: 'purchases' | 'imports', branchId: string): Promise<RraPullStatusDto> {
  const state = await prisma.syncState.findUnique({ where: { kind: `${kind}:${branchId}` } });
  return {
    lastReqDt: state?.lastReqDt ?? INITIAL_LAST_REQ_DT,
    lastSyncAt: state?.lastSyncAt?.toISOString() ?? null,
    lastResultCd: state?.lastResultCd ?? null,
    lastResultMsg: state?.lastResultMsg ?? null,
  };
}

/** "20261215183000" → "2026-12-15 18:30:00" (the request date as RRA wants it, shown to people). */
export const formatReqDt = (value: string) => (/^\d{14}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)} ${value.slice(8, 10)}:${value.slice(10, 12)}:${value.slice(12, 14)}` : value);
