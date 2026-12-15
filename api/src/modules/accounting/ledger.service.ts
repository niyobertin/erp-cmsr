import { Prisma, type JournalSource } from '@prisma/client';
import { DEFAULT_ACCOUNTS, Decimal, POSTING_RULES, toKigaliIsoDate } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';

/**
 * The double-entry ledger (CMSR-71). Posting primitives only: every business event calls postEntry() from inside its
 * own transaction, so the entry commits or rolls back together with the document. An entry that does not balance is
 * refused here and, as a second line, by the deferred trigger on JournalLine.
 */
export type Tx = Prisma.TransactionClient;
type Amount = Decimal.Value;
const d2 = (value: Amount) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** A posting line names its account by rule key (resolved from the company's posting rules) or by account id. */
export type PostingLine = { rule?: string; accountId?: string; debit?: Amount; credit?: Amount; memo?: string };

export type PostEntryInput = {
  companyId: string;
  branchId: string;
  date: Date;
  sourceType: JournalSource;
  sourceId?: string | null;
  memo?: string | null;
  userId?: string | null;
  reversesId?: string | null;
  /**
   * What to do when the date falls in a closed month (CMSR-73). 'shift' (business documents, the default) posts the
   * entry today and says so in the memo; 'strict' (manual entries, reversals) is refused with PERIOD_CLOSED.
   */
  periodMode?: 'shift' | 'strict';
  lines: PostingLine[];
};

const monthOf = (date: Date) => {
  const [year, month] = toKigaliIsoDate(date).split('-');
  return { year: Number(year), month: Number(month) };
};
const isClosed = async (tx: Tx, companyId: string, date: Date) => {
  const { year, month } = monthOf(date);
  return Boolean(await tx.fiscalPeriod.findFirst({ where: { companyId, year, month, status: 'CLOSED' }, select: { id: true } }));
};

/** Creates the default chart and posting rules of a company the first time it is needed (idempotent). */
export async function ensureChart(tx: Tx, companyId: string): Promise<void> {
  if ((await tx.postingRule.count({ where: { companyId } })) >= POSTING_RULES.length) return;
  for (const account of DEFAULT_ACCOUNTS) {
    await tx.account.upsert({
      where: { companyId_code: { companyId, code: account.code } },
      create: { companyId, code: account.code, name: account.name, type: account.type, isSystem: true },
      update: {},
    });
  }
  for (const account of DEFAULT_ACCOUNTS) {
    if (!account.parent) continue;
    const parent = await tx.account.findUnique({ where: { companyId_code: { companyId, code: account.parent } } });
    await tx.account.updateMany({ where: { companyId, code: account.code, parentId: null }, data: { parentId: parent?.id ?? null } });
  }
  const byCode = new Map((await tx.account.findMany({ where: { companyId }, select: { id: true, code: true } })).map((row) => [row.code, row.id]));
  for (const rule of POSTING_RULES) {
    const accountId = byCode.get(rule.defaultCode);
    if (!accountId) continue;
    await tx.postingRule.upsert({
      where: { companyId_key: { companyId, key: rule.key } },
      create: { companyId, key: rule.key, accountId },
      update: {},
    });
  }
}

/** rule key → account id for a company (after ensureChart). */
export async function loadRules(tx: Tx, companyId: string): Promise<Map<string, string>> {
  await ensureChart(tx, companyId);
  const rows = await tx.postingRule.findMany({ where: { companyId }, select: { key: true, accountId: true } });
  return new Map(rows.map((row) => [row.key, row.accountId]));
}

/** The rule key of a payment method of code class 07 (falls back to OTHER). */
export const methodRule = (methodCd: string | null | undefined): string => (methodCd && /^0[1-7]$/.test(methodCd) ? `METHOD_${methodCd}` : 'METHOD_07');

/**
 * Posts one balanced entry. With a sourceId the call is idempotent: an event that already has its entry is left
 * alone (returns null), which is what makes the backfill safe to run twice. Zero lines are dropped.
 */
export async function postEntry(tx: Tx, input: PostEntryInput): Promise<{ id: string; entryNo: number } | null> {
  const rules = await loadRules(tx, input.companyId);
  if (input.sourceId) {
    const existing = await tx.journalEntry.findFirst({
      where: { companyId: input.companyId, sourceType: input.sourceType, sourceId: input.sourceId },
      select: { id: true },
    });
    if (existing) return null;
  }
  let date = input.date;
  let memo = input.memo ?? null;
  if (await isClosed(tx, input.companyId, date)) {
    const { year, month } = monthOf(date);
    const label = `${year}-${String(month).padStart(2, '0')}`;
    const now = new Date();
    if (input.periodMode === 'strict' || (await isClosed(tx, input.companyId, now))) {
      throw new AppError(409, 'PERIOD_CLOSED', `The period ${label} is closed: no entry can be dated in it`, { period: label });
    }
    date = now;
    memo = `${memo ?? ''} [posted late: ${label} is closed]`.trim().slice(0, 300);
  }
  const lines = input.lines
    .map((line) => {
      const accountId = line.accountId ?? (line.rule ? rules.get(line.rule) : undefined);
      if (!accountId) throw new AppError(500, 'POSTING_RULE_MISSING', `No account is set for ${line.rule ?? 'a posting line'}`);
      return { accountId, debit: d2(line.debit ?? 0), credit: d2(line.credit ?? 0), memo: line.memo ?? null };
    })
    .filter((line) => !line.debit.isZero() || !line.credit.isZero());
  const debit = lines.reduce((sum, line) => sum.plus(line.debit), new Decimal(0));
  const credit = lines.reduce((sum, line) => sum.plus(line.credit), new Decimal(0));
  if (lines.length === 0) return null;
  if (!debit.equals(credit)) {
    throw new AppError(422, 'ENTRY_NOT_BALANCED', `The entry does not balance: debit ${debit.toFixed(2)}, credit ${credit.toFixed(2)}`, {
      debit: debit.toFixed(2),
      credit: credit.toFixed(2),
    });
  }
  const seq = await tx.journalEntrySequence.upsert({
    where: { companyId: input.companyId },
    create: { companyId: input.companyId, last: 1 },
    update: { last: { increment: 1 } },
  });
  const entry = await tx.journalEntry.create({
    data: {
      companyId: input.companyId,
      branchId: input.branchId,
      entryNo: seq.last,
      date,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      memo,
      reversesId: input.reversesId ?? null,
      createdById: input.userId ?? null,
    },
  });
  await tx.journalLine.createMany({
    data: lines.map((line) => ({ entryId: entry.id, accountId: line.accountId, debit: line.debit.toFixed(2), credit: line.credit.toFixed(2), memo: line.memo })),
  });
  return { id: entry.id, entryNo: entry.entryNo };
}
