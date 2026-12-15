import { Prisma, type JournalSource } from '@prisma/client';
import {
  POSTING_RULES,
  Decimal,
  kigaliDayStart,
  type AccountDto,
  type CreateAccount,
  type GlEntryDto,
  type GlEntryListDto,
  type LedgerDto,
  type LedgerQuery,
  type ListEntriesQuery,
  type ManualEntry,
  type PostingRuleDto,
  type SavePostingRules,
  type UpdateAccount,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { ensureChart, loadRules, postEntry, type Tx } from './ledger.service.js';

export type Ctx = { userId: string; companyId: string; branchId?: string; ip?: string };

const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const DAY = 86_400_000;
const debitNormal = (type: string) => type === 'ASSET' || type === 'EXPENSE';
const signed = (type: string, debit: Decimal.Value, credit: Decimal.Value) =>
  debitNormal(type) ? new Decimal(debit).minus(credit) : new Decimal(credit).minus(debit);

const range = (from?: string, to?: string): Prisma.JournalEntryWhereInput['date'] | undefined => {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: kigaliDayStart(from) } : {}), ...(to ? { lt: new Date(kigaliDayStart(to).getTime() + DAY) } : {}) };
};

const toAccountDto = (row: Prisma.AccountGetPayload<object>, balance: Decimal.Value = 0): AccountDto => ({
  id: row.id,
  code: row.code,
  name: row.name,
  type: row.type,
  parentId: row.parentId,
  active: row.active,
  isSystem: row.isSystem,
  balance: d2(balance),
});

/** The chart with each account's balance (all posted entries). */
export async function listAccounts(ctx: Ctx): Promise<AccountDto[]> {
  await prisma.$transaction((tx) => ensureChart(tx, ctx.companyId));
  const [accounts, totals] = await Promise.all([
    prisma.account.findMany({ where: { companyId: ctx.companyId }, orderBy: { code: 'asc' } }),
    prisma.journalLine.groupBy({ by: ['accountId'], where: { entry: { companyId: ctx.companyId } }, _sum: { debit: true, credit: true } }),
  ]);
  const sums = new Map(totals.map((row) => [row.accountId, row._sum]));
  return accounts.map((row) => {
    const sum = sums.get(row.id);
    return toAccountDto(row, signed(row.type, sum?.debit?.toString() ?? 0, sum?.credit?.toString() ?? 0));
  });
}

export async function createAccount(input: CreateAccount, ctx: Ctx): Promise<AccountDto> {
  return prisma.$transaction(async (tx) => {
    await ensureChart(tx, ctx.companyId);
    if (await tx.account.findUnique({ where: { companyId_code: { companyId: ctx.companyId, code: input.code } } })) {
      throw new AppError(409, 'ACCOUNT_CODE_TAKEN', `Account ${input.code} already exists`, { field: 'code' });
    }
    if (input.parentId) {
      const parent = await tx.account.findFirst({ where: { id: input.parentId, companyId: ctx.companyId } });
      if (!parent) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Parent account not found', { field: 'parentId' });
      if (parent.type !== input.type) throw new AppError(422, 'ACCOUNT_TYPE_MISMATCH', 'A sub-account has the type of its parent', { field: 'type' });
    }
    const row = await tx.account.create({ data: { companyId: ctx.companyId, code: input.code, name: input.name, type: input.type, parentId: input.parentId ?? null } });
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'Account', entityId: row.id, after: { code: row.code, name: row.name, type: row.type }, ip: ctx.ip });
    return toAccountDto(row);
  });
}

/** Accounts are renamed or deactivated, never deleted (entries keep pointing at them). */
export async function updateAccount(id: string, input: UpdateAccount, ctx: Ctx): Promise<AccountDto> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.account.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!before) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
    if (input.active === false && (await tx.postingRule.count({ where: { accountId: id } })) > 0) {
      throw new AppError(409, 'ACCOUNT_IN_USE_BY_RULE', 'A posting rule uses this account: point the rule at another account first');
    }
    const row = await tx.account.update({ where: { id }, data: { ...(input.name ? { name: input.name } : {}), ...(input.active === undefined ? {} : { active: input.active }) } });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Account',
      entityId: id,
      before: { name: before.name, active: before.active },
      after: { name: row.name, active: row.active },
      ip: ctx.ip,
    });
    return toAccountDto(row);
  });
}

const entryInclude = { lines: { include: { account: { select: { code: true, name: true } } }, orderBy: [{ debit: 'desc' }, { credit: 'asc' }] } } satisfies Prisma.JournalEntryInclude;
type EntryRow = Prisma.JournalEntryGetPayload<{ include: typeof entryInclude }>;

function toEntryDto(row: EntryRow, reversedBy: string | null): GlEntryDto {
  return {
    id: row.id,
    entryNo: row.entryNo,
    date: row.date.toISOString(),
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    memo: row.memo,
    reversesId: row.reversesId,
    reversedById: reversedBy,
    postedAt: row.postedAt.toISOString(),
    totalDebit: d2(row.lines.reduce((sum, line) => sum.plus(line.debit.toString()), new Decimal(0))),
    lines: row.lines.map((line) => ({
      id: line.id,
      accountId: line.accountId,
      accountCode: line.account.code,
      accountName: line.account.name,
      debit: d2(line.debit.toString()),
      credit: d2(line.credit.toString()),
      memo: line.memo,
    })),
  };
}

async function reversedMap(tx: Tx | typeof prisma, ids: string[]): Promise<Map<string, string>> {
  const rows = await tx.journalEntry.findMany({ where: { reversesId: { in: ids } }, select: { id: true, reversesId: true } });
  return new Map(rows.map((row) => [row.reversesId!, row.id]));
}

export async function listEntries(query: ListEntriesQuery, ctx: Ctx): Promise<GlEntryListDto> {
  const where: Prisma.JournalEntryWhereInput = {
    companyId: ctx.companyId,
    ...(query.sourceType ? { sourceType: query.sourceType as JournalSource } : {}),
    ...(range(query.from, query.to) ? { date: range(query.from, query.to) } : {}),
    ...(query.accountId ? { lines: { some: { accountId: query.accountId } } } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.journalEntry.count({ where }),
    prisma.journalEntry.findMany({ where, include: entryInclude, orderBy: [{ date: 'desc' }, { entryNo: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  const reversed = await reversedMap(prisma, rows.map((row) => row.id));
  return { data: rows.map((row) => toEntryDto(row, reversed.get(row.id) ?? null)), total, page: query.page, pageSize: query.pageSize };
}

export async function getEntry(id: string, ctx: Ctx): Promise<GlEntryDto> {
  const row = await prisma.journalEntry.findFirst({ where: { id, companyId: ctx.companyId }, include: entryInclude });
  if (!row) throw new AppError(404, 'ENTRY_NOT_FOUND', 'Journal entry not found');
  return toEntryDto(row, (await reversedMap(prisma, [id])).get(id) ?? null);
}

/** A hand-made entry: balanced, on active accounts of this company. Once posted it never changes. */
export async function createManualEntry(input: ManualEntry, ctx: Ctx): Promise<GlEntryDto> {
  if (!ctx.branchId) throw new AppError(400, 'BRANCH_REQUIRED', 'Choose a branch');
  const branchId = ctx.branchId;
  const id = await prisma.$transaction(async (tx) => {
    const ids = [...new Set(input.lines.map((line) => line.accountId))];
    const accounts = await tx.account.findMany({ where: { id: { in: ids }, companyId: ctx.companyId } });
    if (accounts.length !== ids.length) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'An account on the entry was not found');
    const inactive = accounts.find((account) => !account.active);
    if (inactive) throw new AppError(422, 'ACCOUNT_INACTIVE', `Account ${inactive.code} is deactivated`);
    for (const [index, line] of input.lines.entries()) {
      if (line.debit > 0 === line.credit > 0) {
        throw new AppError(422, 'LINE_ONE_SIDE', 'Each line has either a debit or a credit', { field: `lines.${index}` });
      }
    }
    const posted = await postEntry(tx, {
      companyId: ctx.companyId,
      branchId,
      date: kigaliDayStart(input.date),
      sourceType: 'MANUAL',
      memo: input.memo,
      userId: ctx.userId,
      periodMode: 'strict',
      lines: input.lines.map((line) => ({ accountId: line.accountId, debit: line.debit, credit: line.credit, memo: line.memo })),
    });
    if (!posted) throw new AppError(422, 'ENTRY_EMPTY', 'The entry has no amounts');
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'JournalEntry', entityId: posted.id, after: { entryNo: posted.entryNo, memo: input.memo, lines: input.lines.length }, ip: ctx.ip });
    return posted.id;
  });
  return getEntry(id, ctx);
}

/** The correction of a posted entry: a new entry with every debit and credit swapped. An entry is reversed once. */
export async function reverseEntry(id: string, ctx: Ctx): Promise<GlEntryDto> {
  const reversalId = await prisma.$transaction(async (tx) => {
    const original = await tx.journalEntry.findFirst({ where: { id, companyId: ctx.companyId }, include: { lines: true } });
    if (!original) throw new AppError(404, 'ENTRY_NOT_FOUND', 'Journal entry not found');
    if (original.reversesId) throw new AppError(409, 'ENTRY_IS_REVERSAL', 'A reversing entry cannot be reversed again: post a new entry');
    if (await tx.journalEntry.findUnique({ where: { reversesId: id } })) throw new AppError(409, 'ENTRY_ALREADY_REVERSED', 'This entry was already reversed');
    const posted = await postEntry(tx, {
      companyId: ctx.companyId,
      branchId: ctx.branchId ?? original.branchId,
      date: new Date(),
      sourceType: 'MANUAL',
      memo: `Reversal of entry ${original.entryNo}${original.memo ? `: ${original.memo}` : ''}`.slice(0, 300),
      userId: ctx.userId,
      periodMode: 'strict',
      reversesId: original.id,
      lines: original.lines.map((line) => ({ accountId: line.accountId, debit: line.credit.toString(), credit: line.debit.toString(), memo: line.memo ?? undefined })),
    });
    if (!posted) throw new AppError(422, 'ENTRY_EMPTY', 'Nothing to reverse');
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'JournalEntry', entityId: posted.id, after: { reverses: original.entryNo, entryNo: posted.entryNo }, ip: ctx.ip });
    return posted.id;
  });
  return getEntry(reversalId, ctx);
}

/** One account's movements with a running balance; the opening balance is everything before `from`. */
export async function accountLedger(accountId: string, query: LedgerQuery, ctx: Ctx): Promise<LedgerDto> {
  const account = await prisma.account.findFirst({ where: { id: accountId, companyId: ctx.companyId } });
  if (!account) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
  const dates = range(query.from, query.to);
  const before = query.from
    ? await prisma.journalLine.aggregate({ where: { accountId, entry: { date: { lt: kigaliDayStart(query.from) } } }, _sum: { debit: true, credit: true } })
    : null;
  const opening = signed(account.type, before?._sum.debit?.toString() ?? 0, before?._sum.credit?.toString() ?? 0);
  const lines = await prisma.journalLine.findMany({
    where: { accountId, entry: { companyId: ctx.companyId, ...(dates ? { date: dates } : {}) } },
    include: { entry: true },
    orderBy: [{ entry: { date: 'asc' } }, { entry: { entryNo: 'asc' } }],
  });
  let running = opening;
  const rows = lines.map((line) => {
    running = running.plus(signed(account.type, line.debit.toString(), line.credit.toString()));
    return {
      entryId: line.entryId,
      entryNo: line.entry.entryNo,
      date: line.entry.date.toISOString(),
      sourceType: line.entry.sourceType,
      memo: line.memo ?? line.entry.memo,
      debit: d2(line.debit.toString()),
      credit: d2(line.credit.toString()),
      balance: d2(running),
    };
  });
  const totals = await prisma.journalLine.aggregate({ where: { accountId, entry: { companyId: ctx.companyId } }, _sum: { debit: true, credit: true } });
  return {
    account: toAccountDto(account, signed(account.type, totals._sum.debit?.toString() ?? 0, totals._sum.credit?.toString() ?? 0)),
    opening: d2(opening),
    rows,
    closing: d2(running),
  };
}

export async function listPostingRules(ctx: Ctx): Promise<PostingRuleDto[]> {
  const rules = await prisma.$transaction((tx) => loadRules(tx, ctx.companyId));
  const accounts = new Map((await prisma.account.findMany({ where: { companyId: ctx.companyId } })).map((row) => [row.id, row]));
  return POSTING_RULES.flatMap((rule) => {
    const account = accounts.get(rules.get(rule.key) ?? '');
    return account ? [{ key: rule.key, label: rule.label, accountId: account.id, accountCode: account.code, accountName: account.name }] : [];
  });
}

export async function savePostingRules(input: SavePostingRules, ctx: Ctx): Promise<PostingRuleDto[]> {
  await prisma.$transaction(async (tx) => {
    await ensureChart(tx, ctx.companyId);
    const known = new Set(POSTING_RULES.map((rule) => rule.key));
    for (const { key, accountId } of input.rules) {
      if (!known.has(key)) throw new AppError(422, 'POSTING_RULE_UNKNOWN', `Unknown posting rule ${key}`, { field: key });
      const account = await tx.account.findFirst({ where: { id: accountId, companyId: ctx.companyId } });
      if (!account) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found', { field: key });
      if (!account.active) throw new AppError(422, 'ACCOUNT_INACTIVE', `Account ${account.code} is deactivated`, { field: key });
      const before = await tx.postingRule.findUnique({ where: { companyId_key: { companyId: ctx.companyId, key } } });
      if (before?.accountId === accountId) continue;
      await tx.postingRule.upsert({ where: { companyId_key: { companyId: ctx.companyId, key } }, create: { companyId: ctx.companyId, key, accountId }, update: { accountId } });
      await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'PostingRule', entityId: key, before: { accountId: before?.accountId ?? null }, after: { accountId }, ip: ctx.ip });
    }
  });
  return listPostingRules(ctx);
}
