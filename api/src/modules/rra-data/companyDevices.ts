import type { PrismaClient } from '@prisma/client';
import { requireTin } from '../../lib/tin.js';
import type { SyncDevice } from '../rra/rra.sync.js';

/**
 * One initialized, active device per company (head office first, then the oldest), for the worker's
 * hourly notices / branch list sync (CMSR-27). Companies without one are skipped until they initialize.
 */
export async function listCompanySyncDevices(db: PrismaClient): Promise<(SyncDevice & { companyId: string })[]> {
  const devices = await db.device.findMany({
    where: { active: true, initializedAt: { not: null }, branch: { active: true } },
    select: { id: true, vsdcBaseUrl: true, branch: { select: { bhfId: true, isHq: true, companyId: true, company: { select: { tin: true } } } } },
    orderBy: [{ initializedAt: 'asc' }],
  });
  const byCompany = new Map<string, SyncDevice & { companyId: string; isHq: boolean }>();
  for (const device of devices) {
    const current = byCompany.get(device.branch.companyId);
    if (current && (current.isHq || !device.branch.isHq)) continue;
    byCompany.set(device.branch.companyId, {
      id: device.id,
      vsdcBaseUrl: device.vsdcBaseUrl,
      tin: requireTin(device.branch.company.tin),
      bhfId: device.branch.bhfId,
      companyId: device.branch.companyId,
      isHq: device.branch.isHq,
    });
  }
  return [...byCompany.values()].map(({ isHq: _isHq, ...device }) => device);
}
