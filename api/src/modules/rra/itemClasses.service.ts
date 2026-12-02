import { Prisma } from '@prisma/client';
import type { ItemClassDto, SearchItemClassesQuery } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

type ItemClassRow = { code: string; name: string; level: number; taxTyCd: string | null; majorTarget: boolean | null; active: boolean };

const toDto = (row: ItemClassRow): ItemClassDto => ({ ...row });

/** Escapes LIKE wildcards so user input is always literal. */
const likeLiteral = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * Picker search (CMSR-26). Only active classes. Every value is a bound parameter (`$queryRaw`
 * template), never concatenated SQL.
 *  - digits only → code prefix match, ordered by code (varchar_pattern_ops index)
 *  - text → names containing the text, then fuzzy trigram matches (GIN pg_trgm index), best
 *    similarity first
 *  - empty → the first classes by code
 */
export async function search({ q, level, limit }: SearchItemClassesQuery): Promise<ItemClassDto[]> {
  const term = q.trim();
  const levelFilter = level === undefined ? Prisma.empty : Prisma.sql`AND "level" = ${level}`;
  let rows: ItemClassRow[];
  if (term === '') {
    rows = await prisma.$queryRaw<ItemClassRow[]>`
      SELECT "code", "name", "level", "taxTyCd", "majorTarget", "active" FROM "ItemClass"
      WHERE "active" ${levelFilter} ORDER BY "code" LIMIT ${limit}`;
  } else if (/^\d+$/.test(term)) {
    rows = await prisma.$queryRaw<ItemClassRow[]>`
      SELECT "code", "name", "level", "taxTyCd", "majorTarget", "active" FROM "ItemClass"
      WHERE "active" AND "code" LIKE ${`${likeLiteral(term)}%`} ${levelFilter}
      ORDER BY "code" LIMIT ${limit}`;
  } else {
    // 1) substring matches (trigram index serves ILIKE), best similarity first; 2) only when that gives
    // fewer than `limit`, fuzzy matches (% operator: typos, word order) fill the rest.
    // pg_trgm operators are declared cheap, so on a list this size the planner prefers a sequential
    // scan computing similarity() for every row (~300 ms at 50k rows); seq scans are disabled for
    // these statements only, so they use the GIN index.
    const select = Prisma.sql`SELECT "code", "name", "level", "taxTyCd", "majorTarget", "active" FROM "ItemClass"`;
    const [, exact] = await prisma.$transaction([
      prisma.$executeRaw`SET LOCAL enable_seqscan = off`,
      prisma.$queryRaw<ItemClassRow[]>`${select}
        WHERE "active" AND "name" ILIKE ${`%${likeLiteral(term)}%`} ${levelFilter}
        ORDER BY similarity("name", ${term}) DESC, "code" LIMIT ${limit}`,
    ]);
    rows = exact;
    if (exact.length < limit) {
      const [, fuzzy] = await prisma.$transaction([
        prisma.$executeRaw`SET LOCAL enable_seqscan = off`,
        prisma.$queryRaw<ItemClassRow[]>`${select}
          WHERE "active" AND "name" % ${term} ${levelFilter}
          ORDER BY similarity("name", ${term}) DESC, "code" LIMIT ${limit}`,
      ]);
      const seen = new Set(exact.map((row) => row.code));
      rows = [...exact, ...fuzzy.filter((row) => !seen.has(row.code))].slice(0, limit);
    }
  }
  return rows.map(toDto);
}

/**
 * Item classes service validate() (used by items, CMSR-34): the code must be an active RRA item class,
 * otherwise 422 ITEM_CLASS_INVALID.
 */
export async function validate(code: string | null | undefined): Promise<ItemClassDto> {
  const value = code?.trim();
  const row = value ? await prisma.itemClass.findUnique({ where: { code: value } }) : null;
  if (!row || !row.active) {
    throw new AppError(422, 'ITEM_CLASS_INVALID', `"${value ?? ''}" is not an active RRA item classification`, {
      field: 'itemClsCd',
      itemClsCd: value ?? null,
    });
  }
  return toDto(row);
}
