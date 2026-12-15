import { Prisma } from '@prisma/client';
import {
  Decimal,
  toKigaliIsoDate,
  type BankStatementLineDto,
  type CreateReconciliation,
  type LedgerLineDto,
  type ReconciliationDetailDto,
  type ReconciliationDto,
  type SaveMatches,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

export type Ctx = { userId: string; companyId: string; ip?: string };

/**
 * Bank reconciliation (CMSR-72). A bank account points at a ledger account (BankAccount.accountId = account code).
 * A statement is imported as lines (money in positive); each line is matched to the ledger line that holds the same
 * movement. A ledger line is reconciled once, ever.
 *
 *   clearedBalance = Σ (debit − credit) of the ledger lines reconciled in earlier closed statements + this one's matches
 *   difference     = statementBalance − clearedBalance      → the statement can be closed only at 0.00
 *
 * A bank movement that is not in the books (a fee, interest) shows as an unmatched statement line and keeps the
 * difference open until it is booked (a manual journal entry) and matched.
 */
const DAY = 86_400_000;
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** A calendar day stored in a DATE column: UTC midnight, so it reads back as the same day. */
const dateOnly = (iso: string) => new Date(`${iso}T00:00:00Z`);
const money = (value: Decimal.Value) => d2(value).toFixed(2);
const lineAmount = (line: { debit: Prisma.Decimal; credit: Prisma.Decimal }) => new Decimal(line.debit.toString()).minus(line.credit.toString());

async function ledgerAccountOf(companyId: string, bankAccountId: string) {
  const bank = await prisma.bankAccount.findFirst({ where: { id: bankAccountId, companyId } });
  if (!bank) throw new AppError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Bank account not found');
  const account = await prisma.account.findUnique({ where: { companyId_code: { companyId, code: bank.accountId } } });
  if (!account) {
    throw new AppError(422, 'BANK_LEDGER_ACCOUNT_MISSING', `Account ${bank.accountId} is not in the chart of accounts: add it, or point the bank account at an existing account`, { code: bank.accountId });
  }
  return { bank, account };
}

async function load(id: string, ctx: { companyId: string }) {
  const rec = await prisma.bankReconciliation.findFirst({ where: { id, companyId: ctx.companyId }, include: { lines: { orderBy: [{ lineDate: 'asc' }, { ref: 'asc' }] } } });
  if (!rec) throw new AppError(404, 'RECONCILIATION_NOT_FOUND', 'Bank reconciliation not found');
  return rec;
}

/** Book balance of every ledger line reconciled in other, closed statements of the same bank account. */
async function priorCleared(companyId: string, bankAccountId: string, exceptId: string): Promise<Decimal> {
  const rows = await prisma.bankStatementLine.findMany({
    where: { journalLineId: { not: null }, reconciliation: { companyId, bankAccountId, status: 'CLOSED', id: { not: exceptId } } },
    select: { journalLineId: true },
  });
  if (rows.length === 0) return new Decimal(0);
  const lines = await prisma.journalLine.findMany({ where: { id: { in: rows.map((r) => r.journalLineId!) } }, select: { debit: true, credit: true } });
  return lines.reduce((sum, line) => sum.plus(lineAmount(line)), new Decimal(0));
}

async function header(rec: Awaited<ReturnType<typeof load>>): Promise<ReconciliationDto> {
  const { bank, account } = await ledgerAccountOf(rec.companyId, rec.bankAccountId);
  const matchedIds = rec.lines.map((l) => l.journalLineId).filter((x): x is string => Boolean(x));
  const matched = matchedIds.length ? await prisma.journalLine.findMany({ where: { id: { in: matchedIds } }, select: { debit: true, credit: true } }) : [];
  const cleared = (await priorCleared(rec.companyId, rec.bankAccountId, rec.id)).plus(matched.reduce((sum, line) => sum.plus(lineAmount(line)), new Decimal(0)));
  return {
    id: rec.id,
    bankAccountId: rec.bankAccountId,
    bankAccountName: bank.name,
    ledgerAccountCode: account.code,
    statementDate: toKigaliIsoDate(rec.statementDate),
    statementBalance: money(rec.statementBalance.toString()),
    status: rec.status,
    createdAt: rec.createdAt.toISOString(),
    closedAt: rec.closedAt?.toISOString() ?? null,
    clearedBalance: money(cleared),
    difference: money(new Decimal(rec.statementBalance.toString()).minus(cleared)),
    lineCount: rec.lines.length,
    matchedCount: matchedIds.length,
  };
}

export async function listReconciliations(ctx: { companyId: string }, bankAccountId?: string): Promise<ReconciliationDto[]> {
  const rows = await prisma.bankReconciliation.findMany({
    where: { companyId: ctx.companyId, ...(bankAccountId ? { bankAccountId } : {}) },
    include: { lines: true },
    orderBy: [{ statementDate: 'desc' }, { createdAt: 'desc' }],
    take: 100,
  });
  return Promise.all(rows.map((row) => header(row)));
}

export async function createReconciliation(input: CreateReconciliation, ctx: Ctx): Promise<ReconciliationDto> {
  await ledgerAccountOf(ctx.companyId, input.bankAccountId);
  if (await prisma.bankReconciliation.findFirst({ where: { companyId: ctx.companyId, bankAccountId: input.bankAccountId, status: 'OPEN' } })) {
    throw new AppError(409, 'RECONCILIATION_ALREADY_OPEN', 'This bank account already has an open reconciliation: finish or close it first');
  }
  const rec = await prisma.$transaction(async (tx) => {
    const row = await tx.bankReconciliation.create({
      data: { companyId: ctx.companyId, bankAccountId: input.bankAccountId, statementDate: dateOnly(input.statementDate), statementBalance: money(input.statementBalance), createdById: ctx.userId },
      include: { lines: true },
    });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'BankReconciliation', entityId: row.id, after: { bankAccountId: input.bankAccountId, statementDate: input.statementDate, statementBalance: money(input.statementBalance) }, ip: ctx.ip });
    return row;
  });
  return header(rec);
}

/* ---------- CSV import ---------- */
const parseDate = (value: string): string | null => {
  const v = value.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return null;
};
const parseAmount = (value: string): Decimal | null => {
  const cleaned = value.trim().replace(/\s/g, '').replace(/,/g, '');
  const negative = /^\(.*\)$/.test(cleaned);
  const digits = cleaned.replace(/[()]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(digits)) return null;
  const n = new Decimal(digits);
  return negative ? n.neg() : n;
};
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === ';' || ch === '\t') {
      out.push(cell);
      cell = '';
    } else cell += ch;
  }
  out.push(cell);
  return out;
}

/** CSV columns: date, reference, amount (money in positive, out negative). A header row is skipped. Duplicates are ignored. */
export function parseStatementCsv(csv: string): { rows: { date: string; ref: string; amount: Decimal }[]; errors: string[] } {
  const rows: { date: string; ref: string; amount: Decimal }[] = [];
  const errors: string[] = [];
  csv.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) return;
    const cells = splitCsvLine(raw);
    const date = parseDate(cells[0] ?? '');
    if (!date && index === 0) return; // header
    const amount = parseAmount(cells[cells.length - 1] ?? '');
    if (!date || !amount || cells.length < 3) {
      errors.push(`Line ${index + 1}: expected date, reference, amount`);
      return;
    }
    rows.push({ date, ref: cells.slice(1, -1).join(' ').trim().slice(0, 100) || '-', amount: d2(amount) });
  });
  return { rows, errors };
}

export async function importStatement(id: string, csv: string, ctx: Ctx): Promise<{ imported: number; skipped: number }> {
  const rec = await load(id, ctx);
  if (rec.status !== 'OPEN') throw new AppError(409, 'RECONCILIATION_CLOSED', 'This reconciliation is closed');
  const { rows, errors } = parseStatementCsv(csv);
  if (errors.length) throw new AppError(422, 'STATEMENT_CSV_INVALID', errors.slice(0, 5).join('; '), { errors: errors.slice(0, 20) });
  if (rows.length === 0) throw new AppError(422, 'STATEMENT_CSV_EMPTY', 'No statement lines found');
  if (rows.length > 2000) throw new AppError(422, 'STATEMENT_CSV_TOO_LARGE', 'At most 2000 lines per import');
  const have = new Set(rec.lines.map((l) => `${toKigaliIsoDate(l.lineDate)}|${l.ref}|${money(l.amount.toString())}`));
  const fresh = rows.filter((row) => {
    const key = `${row.date}|${row.ref}|${money(row.amount)}`;
    if (have.has(key)) return false;
    have.add(key);
    return true;
  });
  await prisma.$transaction(async (tx) => {
    await tx.bankStatementLine.createMany({ data: fresh.map((row) => ({ reconciliationId: id, lineDate: dateOnly(row.date), ref: row.ref, amount: money(row.amount) })) });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'BankReconciliation', entityId: id, after: { imported: fresh.length, skipped: rows.length - fresh.length }, ip: ctx.ip });
  });
  return { imported: fresh.length, skipped: rows.length - fresh.length };
}

/* ---------- Matching ---------- */
async function candidateLines(rec: Awaited<ReturnType<typeof load>>, accountId: string) {
  const reconciledElsewhere = await prisma.bankStatementLine.findMany({
    where: { journalLineId: { not: null }, reconciliationId: { not: rec.id } },
    select: { journalLineId: true },
  });
  const taken = reconciledElsewhere.map((r) => r.journalLineId!);
  const ownIds = rec.lines.map((l) => l.journalLineId).filter((x): x is string => Boolean(x));
  const end = new Date(rec.statementDate.getTime() + DAY);
  return prisma.journalLine.findMany({
    where: {
      accountId,
      entry: { companyId: rec.companyId },
      OR: [{ id: { in: ownIds } }, { id: { notIn: taken }, entry: { companyId: rec.companyId, date: { lt: end } } }],
    },
    include: { entry: { select: { entryNo: true, date: true, memo: true } } },
    orderBy: [{ entry: { date: 'asc' } }, { entry: { entryNo: 'asc' } }],
  });
}

/** Suggest, for each unmatched statement line, the closest-in-date free ledger line of the same amount within the window. */
export function suggest(
  statement: { id: string; date: Date; amount: Decimal }[],
  ledger: { id: string; date: Date; amount: Decimal }[],
  windowDays: number,
): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const line of statement) {
    const best = ledger
      .filter((l) => !used.has(l.id) && l.amount.equals(line.amount) && Math.abs(l.date.getTime() - line.date.getTime()) <= windowDays * DAY)
      .sort((a, b) => Math.abs(a.date.getTime() - line.date.getTime()) - Math.abs(b.date.getTime() - line.date.getTime()))[0];
    if (best) {
      used.add(best.id);
      out.set(line.id, best.id);
    }
  }
  return out;
}

export async function getReconciliation(id: string, windowDays: number, ctx: { companyId: string }): Promise<ReconciliationDetailDto> {
  const rec = await load(id, ctx);
  const { account } = await ledgerAccountOf(ctx.companyId, rec.bankAccountId);
  const ledger = await candidateLines(rec, account.id);
  const matchedTo = new Map(rec.lines.filter((l) => l.journalLineId).map((l) => [l.journalLineId!, l.id]));
  const free = ledger.filter((l) => !matchedTo.has(l.id)).map((l) => ({ id: l.id, date: l.entry.date, amount: lineAmount(l) }));
  const suggestions = rec.status === 'OPEN' ? suggest(rec.lines.filter((l) => !l.journalLineId).map((l) => ({ id: l.id, date: l.lineDate, amount: new Decimal(l.amount.toString()) })), free, windowDays) : new Map<string, string>();
  const statementLines: BankStatementLineDto[] = rec.lines.map((l) => ({
    id: l.id,
    date: toKigaliIsoDate(l.lineDate),
    ref: l.ref,
    amount: money(l.amount.toString()),
    journalLineId: l.journalLineId,
    suggestedJournalLineId: suggestions.get(l.id) ?? null,
  }));
  const ledgerLines: LedgerLineDto[] = ledger.map((l) => ({
    id: l.id,
    date: toKigaliIsoDate(l.entry.date),
    entryNo: l.entry.entryNo,
    memo: l.memo ?? l.entry.memo,
    amount: money(lineAmount(l)),
    matchedStatementLineId: matchedTo.get(l.id) ?? null,
  }));
  return { ...(await header(rec)), statementLines, ledgerLines };
}

/** Replaces the matches of the given statement lines (journalLineId null removes a match). */
export async function saveMatches(id: string, input: SaveMatches, ctx: Ctx): Promise<ReconciliationDetailDto> {
  const rec = await load(id, ctx);
  if (rec.status !== 'OPEN') throw new AppError(409, 'RECONCILIATION_CLOSED', 'This reconciliation is closed');
  const { account } = await ledgerAccountOf(ctx.companyId, rec.bankAccountId);
  const ownLines = new Map(rec.lines.map((l) => [l.id, l]));
  const wanted = new Map<string, string | null>();
  for (const match of input.matches) {
    if (!ownLines.has(match.statementLineId)) throw new AppError(404, 'STATEMENT_LINE_NOT_FOUND', 'A statement line does not belong to this reconciliation');
    wanted.set(match.statementLineId, match.journalLineId);
  }
  const ids = [...wanted.values()].filter((x): x is string => Boolean(x));
  if (new Set(ids).size !== ids.length) throw new AppError(422, 'LEDGER_LINE_MATCHED_TWICE', 'A ledger line can be matched to one statement line only');
  const ledgerRows = ids.length ? await prisma.journalLine.findMany({ where: { id: { in: ids }, accountId: account.id, entry: { companyId: ctx.companyId } } }) : [];
  if (ledgerRows.length !== ids.length) throw new AppError(404, 'LEDGER_LINE_NOT_FOUND', 'A ledger line is not on this bank account');
  const byId = new Map(ledgerRows.map((l) => [l.id, l]));
  for (const [lineId, journalLineId] of wanted) {
    if (!journalLineId) continue;
    const statementAmount = new Decimal(ownLines.get(lineId)!.amount.toString());
    if (!lineAmount(byId.get(journalLineId)!).equals(statementAmount)) {
      throw new AppError(422, 'MATCH_AMOUNT_DIFFERS', 'The statement line and the ledger line have different amounts');
    }
  }
  try {
    await prisma.$transaction(async (tx) => {
      // Free the lines being re-matched first, so lines can be swapped between statement lines in one call.
      await tx.bankStatementLine.updateMany({ where: { id: { in: [...wanted.keys()] } }, data: { journalLineId: null } });
      for (const [lineId, journalLineId] of wanted) {
        if (journalLineId) await tx.bankStatementLine.update({ where: { id: lineId }, data: { journalLineId } });
      }
      await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'BankReconciliation', entityId: id, after: { matches: input.matches.length }, ip: ctx.ip });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'LEDGER_LINE_ALREADY_RECONCILED', 'A ledger line is already reconciled in another statement');
    }
    throw error;
  }
  return getReconciliation(id, 5, ctx);
}

/** Close at a difference of 0.00 only. A closed reconciliation never changes. */
export async function closeReconciliation(id: string, ctx: Ctx): Promise<ReconciliationDto> {
  const rec = await load(id, ctx);
  if (rec.status !== 'OPEN') throw new AppError(409, 'RECONCILIATION_CLOSED', 'This reconciliation is already closed');
  const before = await header(rec);
  if (!new Decimal(before.difference).isZero()) {
    throw new AppError(422, 'RECONCILIATION_DIFFERENCE', `The statement does not agree with the books yet: difference ${before.difference}`, { difference: before.difference });
  }
  await prisma.$transaction(async (tx) => {
    await tx.bankReconciliation.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date(), closedById: ctx.userId } });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'BankReconciliation', entityId: id, before: { status: 'OPEN' }, after: { status: 'CLOSED', statementBalance: before.statementBalance }, ip: ctx.ip });
  });
  return header(await load(id, ctx));
}
