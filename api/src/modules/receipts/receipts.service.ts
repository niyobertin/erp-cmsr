import { RECEIPT_LABELS } from '@cmsr/receipt-renderer';
import type { ReceiptCountersDto } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, type TenantContext } from '../../lib/tenant.js';

/** GET /receipts/counters?deviceId=: last number per label and the total (X/Z reports, step 55). */
export async function getCounters(deviceId: string, ctx: TenantContext): Promise<ReceiptCountersDto> {
  const device = await prisma.device.findFirst({
    where: { id: deviceId, branch: { companyId: companyFilter(ctx) } },
    select: { id: true, lastSaleRcptNo: true, deviceSerial: true },
  });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  const rows = await prisma.receiptCounter.findMany({ where: { deviceId } });
  const labels = RECEIPT_LABELS.map((label) => {
    const row = rows.find((candidate) => candidate.label === label);
    return { label, lastNo: row?.lastNo ?? 0, mismatchAt: row?.mismatchAt?.toISOString() ?? null, mismatchNote: row?.mismatchNote ?? null };
  });
  const lastMismatch = labels
    .filter((row) => row.mismatchAt)
    .sort((a, b) => (a.mismatchAt! < b.mismatchAt! ? 1 : -1))[0];
  return {
    deviceId: device.id,
    deviceSerial: device.deviceSerial,
    total: device.lastSaleRcptNo,
    labels,
    lastMismatch: lastMismatch ? { label: lastMismatch.label, at: lastMismatch.mismatchAt!, note: lastMismatch.mismatchNote ?? '' } : null,
  };
}
