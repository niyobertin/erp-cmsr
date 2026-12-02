import type { Prisma } from '@prisma/client';
import { formatItemCode, itemCodePrefix, type ProductType } from '@cmsr/shared';

type Tx = Prisma.TransactionClient;

export type ItemCodeInput = {
  originCountry: string;
  itemTyCd: ProductType;
  pkgUnitCd: string;
  qtyUnitCd: string;
};

/**
 * Generates the RRA itemCd (spec 4.17, RRA #27): prefix (origin + type digit + packaging unit +
 * quantity unit) + 7-digit sequence, e.g. RW2NTU0000001.
 *
 * Runs inside the caller's transaction. The sequence row of (company, prefix) is created if missing
 * (INSERT … ON CONFLICT DO NOTHING) and then locked with SELECT … FOR UPDATE, so parallel creates on
 * the same prefix wait for each other and never get the same number. If the caller's transaction rolls
 * back, the increment rolls back with it, so numbers have no gaps.
 */
export async function generate(tx: Tx, companyId: string, input: ItemCodeInput): Promise<string> {
  const prefix = itemCodePrefix(input);
  await tx.$executeRaw`
    INSERT INTO "ItemSequence" ("companyId", "prefix", "lastNo") VALUES (${companyId}::uuid, ${prefix}, 0)
    ON CONFLICT ("companyId", "prefix") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ lastNo: number }[]>`
    SELECT "lastNo" FROM "ItemSequence" WHERE "companyId" = ${companyId}::uuid AND "prefix" = ${prefix} FOR UPDATE`;
  const next = (row?.lastNo ?? 0) + 1;
  const itemCd = formatItemCode(prefix, next);
  await tx.$executeRaw`
    UPDATE "ItemSequence" SET "lastNo" = ${next} WHERE "companyId" = ${companyId}::uuid AND "prefix" = ${prefix}`;
  return itemCd;
}
