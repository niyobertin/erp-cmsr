import type { Prisma } from '@prisma/client';
import { formatCustomerNo } from '@cmsr/shared';

/**
 * Next custNo of the company (9 digits, e.g. "000000001"). Runs in the caller's transaction: the
 * sequence row is created if missing, then locked with SELECT … FOR UPDATE, so parallel creates wait
 * for each other; a rollback also rolls the increment back, so numbers have no gaps.
 */
export async function nextCustomerNo(tx: Prisma.TransactionClient, companyId: string): Promise<string> {
  await tx.$executeRaw`
    INSERT INTO "CustomerSequence" ("companyId", "lastNo") VALUES (${companyId}::uuid, 0)
    ON CONFLICT ("companyId") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ lastNo: number }[]>`
    SELECT "lastNo" FROM "CustomerSequence" WHERE "companyId" = ${companyId}::uuid FOR UPDATE`;
  const next = (row?.lastNo ?? 0) + 1;
  await tx.$executeRaw`UPDATE "CustomerSequence" SET "lastNo" = ${next} WHERE "companyId" = ${companyId}::uuid`;
  return formatCustomerNo(next);
}
