import type { PrismaClient } from '@prisma/client';
import { isVsdcSuccess, companySyncKey, type CompanySyncKind, type CompanySyncResultDto } from '@cmsr/shared';
import { AppError, vsdcResultError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { TenantContext } from '../../lib/tenant.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import { clientFor } from '../rra/rra.service.js';
import { findSyncDevice, type SyncDevice, type VsdcCaller } from '../rra/rra.sync.js';

export type RraDataContext = TenantContext & { branchId?: string };

/**
 * Runs a per-company RRA sync through the company's initialized device (the caller's active branch
 * first). 000 / 001 → the result; another result → its mapped error (lastReqDt unchanged); no answer →
 * 503 VSDC_UNAVAILABLE; no initialized device → 423 DEVICE_NOT_INITIALIZED.
 */
export async function runOnDevice(
  kind: CompanySyncKind,
  companyId: string,
  ctx: RraDataContext,
  run: (db: PrismaClient, vsdc: VsdcCaller, device: SyncDevice) => Promise<CompanySyncResultDto>,
): Promise<CompanySyncResultDto> {
  const device = await findSyncDevice(prisma, { companyId, branchId: ctx.branchId });
  if (!device) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Initialize a VSDC device first: RRA data is downloaded through it');
  let result: CompanySyncResultDto;
  try {
    result = await run(prisma, clientFor(device), device);
  } catch (error) {
    if (error instanceof VsdcUnavailableError) throw new AppError(503, 'VSDC_UNAVAILABLE', 'The VSDC did not answer. Try again in a moment.');
    throw error;
  }
  if (!isVsdcSuccess(result.resultCd)) {
    const state = await prisma.syncState.findUnique({ where: { kind: companySyncKey(kind, companyId) } });
    throw vsdcResultError(result.resultCd, state?.lastResultMsg);
  }
  return result;
}
