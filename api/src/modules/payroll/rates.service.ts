import { Prisma } from '@prisma/client';
import { RATE_CODES, RATE_LABELS, cbhiValueSchema, payeBandsValueSchema, rateOnlyValueSchema, type RateCode, type SaveRateInput, type StatutoryRateDto } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { Rates } from './payroll.calculator.js';

/**
 * Statutory rates (CMSR-75): data with effective dates, never constants in the calculator. The rows created for a new
 * company are PLACEHOLDERS (verified = false): the owner must confirm today's PAYE bands and RSSB / CBHI rates with
 * RRA and RSSB before the first real run, then enter them here and tick "verified".
 */
export type RateCtx = { userId: string; companyId: string; ip?: string };
type Tx = Prisma.TransactionClient;

const PLACEHOLDERS: Record<RateCode, unknown> = {
  PAYE_BANDS: { deductContributions: true, bands: [{ upTo: 60000, rate: 0 }, { upTo: 100000, rate: 0.1 }, { upTo: 200000, rate: 0.2 }, { upTo: null, rate: 0.3 }] },
  RSSB_PENSION_EE: { rate: 0.06 },
  RSSB_PENSION_ER: { rate: 0.06 },
  RSSB_MATERNITY_EE: { rate: 0.003 },
  RSSB_MATERNITY_ER: { rate: 0.003 },
  CBHI: { enabled: true, rate: 0.005 },
};

const schemaOf = (code: RateCode) => (code === 'PAYE_BANDS' ? payeBandsValueSchema : code === 'CBHI' ? cbhiValueSchema : rateOnlyValueSchema);
const iso = (date: Date) => date.toISOString().slice(0, 10);

/** Creates the placeholder rows once per company (never overwrites anything). */
export async function ensureRates(tx: Tx, companyId: string): Promise<void> {
  if ((await tx.statutoryRate.count({ where: { companyId } })) > 0) return;
  await tx.statutoryRate.createMany({
    data: RATE_CODES.map((code) => ({ companyId, code, value: PLACEHOLDERS[code] as Prisma.InputJsonValue, validFrom: new Date('2020-01-01T00:00:00Z'), verified: false })),
    skipDuplicates: true,
  });
}

const toDto = (row: Prisma.StatutoryRateGetPayload<object>): StatutoryRateDto => ({ id: row.id, code: row.code as RateCode, label: RATE_LABELS[row.code as RateCode] ?? row.code, value: row.value, validFrom: iso(row.validFrom), verified: row.verified });

export async function listRates(companyId: string): Promise<StatutoryRateDto[]> {
  await prisma.$transaction((tx) => ensureRates(tx, companyId));
  const rows = await prisma.statutoryRate.findMany({ where: { companyId }, orderBy: [{ code: 'asc' }, { validFrom: 'desc' }] });
  return rows.map(toDto);
}

export async function saveRate(input: SaveRateInput, ctx: RateCtx): Promise<StatutoryRateDto> {
  const parsed = schemaOf(input.code).safeParse(input.value);
  if (!parsed.success) throw new AppError(422, 'RATE_VALUE_INVALID', parsed.error.issues[0]?.message ?? 'The rate value is not valid', { field: 'value' });
  if (input.code === 'PAYE_BANDS') {
    const bands = (parsed.data as { bands: { upTo: number | null }[] }).bands;
    const ascending = bands.every((band, i) => (i === bands.length - 1 ? band.upTo === null : band.upTo !== null && (i === 0 || band.upTo > (bands[i - 1]?.upTo ?? 0))));
    if (!ascending) throw new AppError(422, 'RATE_VALUE_INVALID', 'Bands must go up, and only the last one has no limit', { field: 'value' });
  }
  const validFrom = new Date(`${input.validFrom}T00:00:00Z`);
  return prisma.$transaction(async (tx) => {
    await ensureRates(tx, ctx.companyId);
    const before = await tx.statutoryRate.findUnique({ where: { companyId_code_validFrom: { companyId: ctx.companyId, code: input.code, validFrom } } });
    const value = parsed.data as Prisma.InputJsonValue;
    const row = await tx.statutoryRate.upsert({
      where: { companyId_code_validFrom: { companyId: ctx.companyId, code: input.code, validFrom } },
      create: { companyId: ctx.companyId, code: input.code, value, validFrom, verified: input.verified ?? false },
      update: { value, verified: input.verified ?? false },
    });
    await auditService.record(tx, { userId: ctx.userId, action: 'SETTING_CHANGE', entity: 'StatutoryRate', entityId: row.id, before: before ? { value: before.value, verified: before.verified } : null, after: { code: input.code, validFrom: input.validFrom, value: parsed.data, verified: row.verified }, reason: 'Statutory rate', ip: ctx.ip });
    return toDto(row);
  });
}

/** The rates in force on a day (the row with the latest validFrom on or before it, per code). */
export async function ratesOn(tx: Tx, companyId: string, onDate: string): Promise<{ rates: Rates; allVerified: boolean }> {
  await ensureRates(tx, companyId);
  const rows = await tx.statutoryRate.findMany({ where: { companyId, validFrom: { lte: new Date(`${onDate}T00:00:00Z`) } }, orderBy: { validFrom: 'desc' } });
  const pick = (code: RateCode) => {
    const row = rows.find((r) => r.code === code);
    if (!row) throw new AppError(422, 'RATE_MISSING', `No ${RATE_LABELS[code]} is in force on ${onDate}: add one in the statutory rates`, { code });
    return row;
  };
  const parse = <T>(code: RateCode, schema: { parse: (v: unknown) => T }) => schema.parse(pick(code).value);
  const rate = (code: RateCode) => parse(code, rateOnlyValueSchema).rate;
  return {
    rates: { paye: parse('PAYE_BANDS', payeBandsValueSchema), pensionEe: rate('RSSB_PENSION_EE'), pensionEr: rate('RSSB_PENSION_ER'), maternityEe: rate('RSSB_MATERNITY_EE'), maternityEr: rate('RSSB_MATERNITY_ER'), cbhi: parse('CBHI', cbhiValueSchema) },
    allVerified: RATE_CODES.every((code) => pick(code).verified),
  };
}
