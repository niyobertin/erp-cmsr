import type { PrismaClient } from '@prisma/client';

/**
 * Seed tax types (AGENTS.md §5.6). These are placeholders until the RRA code sync (class 04, CMSR-25)
 * overwrites them; rows already synced from RRA are never touched.
 */
const SEED_TAX_RATES = [
  { code: 'A', name: 'A-Exempt', rate: '0.00', sortOrder: 1 },
  { code: 'B', name: 'B-18.00%', rate: '18.00', sortOrder: 2 },
  { code: 'C', name: 'C-Exports', rate: '0.00', sortOrder: 3 },
  { code: 'D', name: 'D-Non-VAT', rate: '0.00', sortOrder: 4 },
] as const;

export async function seedTaxRates(db: PrismaClient): Promise<void> {
  for (const rate of SEED_TAX_RATES) {
    await db.taxRate.upsert({ where: { code: rate.code }, create: { ...rate, source: 'SEED' }, update: {} });
  }
}
