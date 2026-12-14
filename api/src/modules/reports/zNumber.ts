import type { Prisma } from '@prisma/client';

/**
 * The Z report number the next receipts of a device belong to (rptNo): the last Z number + 1 (CMSR-76).
 * Reading it is enough: the Z report itself takes the device lock and the number.
 */
export async function openZReportNo(tx: Pick<Prisma.TransactionClient, 'zReport'>, deviceId: string): Promise<number> {
  const last = await tx.zReport.findFirst({ where: { deviceId }, orderBy: { reportNo: 'desc' }, select: { reportNo: true } });
  return (last?.reportNo ?? 0) + 1;
}
