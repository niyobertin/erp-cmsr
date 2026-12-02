import type { Prisma } from '@prisma/client';
import type { RraCodeDto } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

type CodeRow = {
  cls: string;
  cd: string;
  name: string;
  description: string | null;
  sortOrder: number;
  userDfnCd1: string | null;
  userDfnCd2: string | null;
  userDfnCd3: string | null;
  active: boolean;
};

const toDto = (row: CodeRow): RraCodeDto => ({
  cls: row.cls,
  cd: row.cd,
  name: row.name,
  description: row.description,
  sortOrder: row.sortOrder,
  userDfnCd1: row.userDfnCd1,
  userDfnCd2: row.userDfnCd2,
  userDfnCd3: row.userDfnCd3,
  active: row.active,
});

/** Codes of one class in RRA sort order (CMSR-25). Inactive codes only on request (history screens). */
export async function listCodes(cls: string, includeInactive = false): Promise<RraCodeDto[]> {
  const rows = await prisma.code.findMany({
    where: { cls, ...(includeInactive ? {} : { active: true }) },
    orderBy: [{ sortOrder: 'asc' }, { cd: 'asc' }],
  });
  return rows.map(toDto);
}

/**
 * CodesService.assertValid (AGENTS.md §7): every RRA field a service saves (packaging unit, quantity
 * unit, refund reason, …) must be an active code of its class; otherwise 422 RRA_CODE_INVALID.
 */
export async function assertValid(
  cls: string,
  cd: string | null | undefined,
  field?: string,
  /** The caller's transaction, so a check inside a transaction never waits for a second pool connection. */
  db: Pick<Prisma.TransactionClient, 'code'> = prisma,
): Promise<RraCodeDto> {
  const code = cd?.trim();
  const row = code ? await db.code.findUnique({ where: { cls_cd: { cls, cd: code } } }) : null;
  if (!row || !row.active) {
    throw new AppError(422, 'RRA_CODE_INVALID', `"${code ?? ''}" is not an active RRA code of class ${cls}`, {
      cls,
      cd: code ?? null,
      ...(field ? { field } : {}),
    });
  }
  return toDto(row);
}
