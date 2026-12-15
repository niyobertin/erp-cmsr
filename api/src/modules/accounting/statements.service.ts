import { Prisma } from '@prisma/client';
import {
  Decimal,
  kigaliDayStart,
  toKigaliIsoDate,
  type BalanceSheetDto,
  type BalanceSheetQuery,
  type BsRowDto,
  type PeriodDto,
  type PlRowDto,
  type ProfitLossDto,
  type ProfitLossQuery,
  type StatementScope,
  type TrialBalanceDto,
  type TrialBalanceQuery,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import type { ExportTable } from '../reports/tableExport.js';

/**
 * Financial statements (CMSR-73), all read from the posted journal: trial balance, profit & loss, balance sheet; per
 * branch or consolidated. Consolidated is open only to a user who can see every active branch of the company.
 * Balances are debit-positive in the trial balance; the other statements show each account on its natural side.
 */
const DAY = 86_400_000;
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const money = (value: Decimal.Value) => d2(value).toFixed(2);
const startOf = (iso: string) => kigaliDayStart(iso);
const nextDay = (iso: string) => new Date(startOf(iso).getTime() + DAY);
const shiftYears = (iso: string, years: number) => `${Number(iso.slice(0, 4)) + years}${iso.slice(4)}`;
const addDays = (iso: string, days: number) => toKigaliIsoDate(new Date(startOf(iso).getTime() + days * DAY));

export type StatementCtx = { companyId: string; userId: string; branchIds: string[]; ip?: string };

/** The branch filter for a statement, or an error when the caller may not see it. */
export async function resolveScope(branchId: string | undefined, ctx: StatementCtx): Promise<StatementScope> {
  if (branchId) {
    if (!ctx.branchIds.includes(branchId)) throw new AppError(403, 'BRANCH_FORBIDDEN', 'You are not assigned to this branch');
    const branch = await prisma.branch.findFirst({ where: { id: branchId, companyId: ctx.companyId }, select: { name: true } });
    if (!branch) throw new AppError(404, 'BRANCH_NOT_FOUND', 'Branch not found');
    return { branchId, branchName: branch.name, consolidated: false };
  }
  const all = await prisma.branch.findMany({ where: { companyId: ctx.companyId, active: true }, select: { id: true } });
  if (all.some((branch) => !ctx.branchIds.includes(branch.id))) {
    throw new AppError(403, 'CONSOLIDATED_NOT_ALLOWED', 'The consolidated statements are for users who can see every branch: choose a branch');
  }
  return { branchId: null, branchName: null, consolidated: true };
}

type Sums = Map<string, { debit: Decimal; credit: Decimal }>;
/** Σ debit and credit per account for entries dated in [from, toExclusive). */
async function sums(companyId: string, scope: StatementScope, from: Date | null, toExclusive: Date | null): Promise<Sums> {
  const rows = await prisma.journalLine.groupBy({
    by: ['accountId'],
    where: {
      entry: {
        companyId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(from || toExclusive ? { date: { ...(from ? { gte: from } : {}), ...(toExclusive ? { lt: toExclusive } : {}) } } : {}),
      },
    },
    _sum: { debit: true, credit: true },
  });
  return new Map(rows.map((row) => [row.accountId, { debit: new Decimal((row._sum.debit ?? 0).toString()), credit: new Decimal((row._sum.credit ?? 0).toString()) }]));
}
const net = (sum: Sums, id: string) => {
  const entry = sum.get(id);
  return entry ? entry.debit.minus(entry.credit) : new Decimal(0);
};

const accountsOf = (companyId: string) => prisma.account.findMany({ where: { companyId }, include: { parent: { select: { code: true } } }, orderBy: { code: 'asc' } });

export async function trialBalance(query: TrialBalanceQuery, ctx: StatementCtx): Promise<TrialBalanceDto> {
  const scope = await resolveScope(query.branchId, ctx);
  const asOf = query.asOf ?? toKigaliIsoDate(new Date());
  const from = query.from ?? `${asOf.slice(0, 4)}-01-01`;
  if (from > asOf) throw new AppError(422, 'PERIOD_INVALID', 'The start date is after the end date', { field: 'from' });
  const [accounts, before, within] = await Promise.all([
    accountsOf(ctx.companyId),
    sums(ctx.companyId, scope, null, startOf(from)),
    sums(ctx.companyId, scope, startOf(from), nextDay(asOf)),
  ]);
  let totalOpening = new Decimal(0);
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  let totalClosing = new Decimal(0);
  const rows = accounts.flatMap((account) => {
    const opening = net(before, account.id);
    const debit = within.get(account.id)?.debit ?? new Decimal(0);
    const credit = within.get(account.id)?.credit ?? new Decimal(0);
    if (opening.isZero() && debit.isZero() && credit.isZero()) return [];
    const closing = opening.plus(debit).minus(credit);
    totalOpening = totalOpening.plus(opening);
    totalDebit = totalDebit.plus(debit);
    totalCredit = totalCredit.plus(credit);
    totalClosing = totalClosing.plus(closing);
    return [{ accountId: account.id, code: account.code, name: account.name, type: account.type, opening: money(opening), debit: money(debit), credit: money(credit), closing: money(closing) }];
  });
  return {
    scope,
    from,
    asOf,
    rows,
    totals: { opening: money(totalOpening), debit: money(totalDebit), credit: money(totalCredit), closing: money(totalClosing) },
    balanced: d2(totalOpening).isZero() && d2(totalClosing).isZero() && d2(totalDebit).equals(d2(totalCredit)),
  };
}

/** Income and expense accounts for a period, on their natural side (income: credit − debit, expense: debit − credit). */
async function plRows(companyId: string, scope: StatementScope, from: string, to: string) {
  const [accounts, within] = await Promise.all([accountsOf(companyId), sums(companyId, scope, startOf(from), nextDay(to))]);
  return accounts
    .filter((a) => a.type === 'INCOME' || a.type === 'EXPENSE')
    .map((account) => {
      const sum = within.get(account.id);
      const debit = sum?.debit ?? new Decimal(0);
      const credit = sum?.credit ?? new Decimal(0);
      return { account, amount: account.type === 'INCOME' ? credit.minus(debit) : debit.minus(credit) };
    });
}

export async function profitLoss(query: ProfitLossQuery, ctx: StatementCtx): Promise<ProfitLossDto> {
  const scope = await resolveScope(query.branchId, ctx);
  const today = toKigaliIsoDate(new Date());
  const to = query.to ?? today;
  const from = query.from ?? `${to.slice(0, 7)}-01`;
  if (from > to) throw new AppError(422, 'PERIOD_INVALID', 'The start date is after the end date', { field: 'from' });
  let compareFrom: string | null = null;
  let compareTo: string | null = null;
  if (query.compare === 'previousYear') {
    compareFrom = shiftYears(from, -1);
    compareTo = shiftYears(to, -1);
  } else if (query.compare === 'previousPeriod') {
    const length = Math.round((startOf(to).getTime() - startOf(from).getTime()) / DAY) + 1;
    compareTo = addDays(from, -1);
    compareFrom = addDays(from, -length);
  }
  const [current, previous] = await Promise.all([plRows(ctx.companyId, scope, from, to), compareFrom && compareTo ? plRows(ctx.companyId, scope, compareFrom, compareTo) : Promise.resolve(null)]);
  const before = new Map(previous?.map((row) => [row.account.id, row.amount]));
  const toRow = (row: (typeof current)[number]): PlRowDto => ({
    accountId: row.account.id,
    code: row.account.code,
    name: row.account.name,
    parentCode: row.account.parent?.code ?? null,
    amount: money(row.amount),
    compare: previous ? money(before.get(row.account.id) ?? 0) : null,
  });
  const keep = (row: (typeof current)[number]) => !row.amount.isZero() || (previous ? !(before.get(row.account.id) ?? new Decimal(0)).isZero() : false);
  const isCost = (row: (typeof current)[number]) => row.account.type === 'EXPENSE' && row.account.code.startsWith('5');
  const income = current.filter((r) => r.account.type === 'INCOME' && keep(r));
  const costOfSales = current.filter((r) => isCost(r) && keep(r));
  const expenses = current.filter((r) => r.account.type === 'EXPENSE' && !isCost(r) && keep(r));
  const total = (rows: { amount: Decimal }[]) => rows.reduce((sum, r) => sum.plus(r.amount), new Decimal(0));
  const totalPrev = (list: (typeof current)[number][]) => list.reduce((sum, r) => sum.plus(before.get(r.account.id) ?? 0), new Decimal(0));
  const inc = total(income);
  const cos = total(costOfSales);
  const exp = total(expenses);
  const incP = totalPrev(income);
  const cosP = totalPrev(costOfSales);
  const expP = totalPrev(expenses);
  return {
    scope,
    from,
    to,
    compareFrom,
    compareTo,
    income: income.map(toRow),
    costOfSales: costOfSales.map(toRow),
    expenses: expenses.map(toRow),
    totals: {
      income: money(inc),
      costOfSales: money(cos),
      grossProfit: money(inc.minus(cos)),
      expenses: money(exp),
      netProfit: money(inc.minus(cos).minus(exp)),
      compare: previous ? { income: money(incP), costOfSales: money(cosP), grossProfit: money(incP.minus(cosP)), expenses: money(expP), netProfit: money(incP.minus(cosP).minus(expP)) } : null,
    },
  };
}

export async function balanceSheet(query: BalanceSheetQuery, ctx: StatementCtx): Promise<BalanceSheetDto> {
  const scope = await resolveScope(query.branchId, ctx);
  const asOf = query.asOf ?? toKigaliIsoDate(new Date());
  const yearStart = startOf(`${asOf.slice(0, 4)}-01-01`);
  const [accounts, upTo, beforeYear] = await Promise.all([accountsOf(ctx.companyId), sums(ctx.companyId, scope, null, nextDay(asOf)), sums(ctx.companyId, scope, null, yearStart)]);
  const side = (type: string): BsRowDto[] =>
    accounts
      .filter((a) => a.type === type)
      .flatMap((account) => {
        const balance = net(upTo, account.id);
        const amount = type === 'ASSET' ? balance : balance.neg();
        return amount.isZero() ? [] : [{ accountId: account.id, code: account.code, name: account.name, amount: money(amount) }];
      });
  const profit = (sum: Sums) => accounts.filter((a) => a.type === 'INCOME' || a.type === 'EXPENSE').reduce((total, a) => total.plus(net(sum, a.id).neg()), new Decimal(0));
  const cumulative = profit(upTo);
  const retained = profit(beforeYear);
  const current = cumulative.minus(retained);
  const assets = side('ASSET');
  const liabilities = side('LIABILITY');
  const equity = side('EQUITY');
  if (!retained.isZero()) equity.push({ accountId: null, code: null, name: 'Retained earnings (previous years)', amount: money(retained) });
  if (!current.isZero() || equity.length === 0) equity.push({ accountId: null, code: null, name: 'Current-period earnings', amount: money(current) });
  const sumOf = (rows: BsRowDto[]) => rows.reduce((total, row) => total.plus(row.amount), new Decimal(0));
  const a = sumOf(assets);
  const l = sumOf(liabilities);
  const e = sumOf(equity);
  return { scope, asOf, assets, liabilities, equity, totals: { assets: money(a), liabilities: money(l), equity: money(e), liabilitiesAndEquity: money(l.plus(e)) }, balanced: d2(a).equals(d2(l.plus(e))) };
}

/* ---------- Tables for CSV / Excel / PDF ---------- */
const left = (key: string, label: string) => ({ key, label, align: 'left' as const });
const right = (key: string, label: string) => ({ key, label, align: 'right' as const });
const scopeText = (scope: StatementScope) => (scope.consolidated ? 'All branches' : (scope.branchName ?? ''));

export function trialBalanceTable(report: TrialBalanceDto): ExportTable {
  return {
    title: `Trial balance ${report.from} to ${report.asOf} · ${scopeText(report.scope)}`,
    columns: [left('code', 'Code'), left('name', 'Account'), right('opening', 'Opening'), right('debit', 'Debit'), right('credit', 'Credit'), right('closing', 'Closing')],
    rows: report.rows.map((row) => ({ code: row.code, name: row.name, opening: row.opening, debit: row.debit, credit: row.credit, closing: row.closing })),
    totals: { code: 'Total', name: '', ...report.totals },
  };
}
export function profitLossTable(report: ProfitLossDto): ExportTable {
  const compare = report.totals.compare !== null;
  const rows: Record<string, string | null>[] = [];
  const section = (title: string, list: PlRowDto[], total: string, totalCompare: string | undefined) => {
    rows.push({ code: '', name: title, amount: '', ...(compare ? { compare: '' } : {}) });
    for (const row of list) rows.push({ code: row.code, name: row.name, amount: row.amount, ...(compare ? { compare: row.compare } : {}) });
    rows.push({ code: '', name: `Total ${title.toLowerCase()}`, amount: total, ...(compare ? { compare: totalCompare ?? '' } : {}) });
  };
  const c = report.totals.compare;
  section('Income', report.income, report.totals.income, c?.income);
  section('Cost of sales', report.costOfSales, report.totals.costOfSales, c?.costOfSales);
  rows.push({ code: '', name: 'Gross profit', amount: report.totals.grossProfit, ...(compare ? { compare: c?.grossProfit ?? '' } : {}) });
  section('Expenses', report.expenses, report.totals.expenses, c?.expenses);
  return {
    title: `Profit and loss ${report.from} to ${report.to} · ${scopeText(report.scope)}`,
    columns: [left('code', 'Code'), left('name', 'Account'), right('amount', 'Amount'), ...(compare ? [right('compare', `${report.compareFrom} to ${report.compareTo}`)] : [])],
    rows,
    totals: { code: 'Net profit', name: '', amount: report.totals.netProfit, ...(compare ? { compare: c?.netProfit ?? '' } : {}) },
  };
}
export function balanceSheetTable(report: BalanceSheetDto): ExportTable {
  const rows: Record<string, string | null>[] = [];
  const section = (title: string, list: BsRowDto[], total: string) => {
    rows.push({ code: '', name: title, amount: '' });
    for (const row of list) rows.push({ code: row.code ?? '', name: row.name, amount: row.amount });
    rows.push({ code: '', name: `Total ${title.toLowerCase()}`, amount: total });
  };
  section('Assets', report.assets, report.totals.assets);
  section('Liabilities', report.liabilities, report.totals.liabilities);
  section('Equity', report.equity, report.totals.equity);
  return { title: `Balance sheet as of ${report.asOf} · ${scopeText(report.scope)}`, columns: [left('code', 'Code'), left('name', 'Account'), right('amount', 'Amount')], rows, totals: { code: 'Liabilities and equity', name: '', amount: report.totals.liabilitiesAndEquity } };
}

/* ---------- Periods ---------- */
const label = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

export async function listPeriods(ctx: { companyId: string }): Promise<PeriodDto[]> {
  const [first, closed, counts] = await Promise.all([
    prisma.journalEntry.findFirst({ where: { companyId: ctx.companyId }, orderBy: { date: 'asc' }, select: { date: true } }),
    prisma.fiscalPeriod.findMany({ where: { companyId: ctx.companyId } }),
    prisma.$queryRaw<{ ym: string; n: bigint }[]>`
      SELECT to_char("date" AT TIME ZONE 'Africa/Kigali', 'YYYY-MM') AS ym, COUNT(*) AS n
      FROM "JournalEntry" WHERE "companyId" = ${ctx.companyId}::uuid GROUP BY 1`,
  ]);
  const todayIso = toKigaliIsoDate(new Date());
  const current = { year: Number(todayIso.slice(0, 4)), month: Number(todayIso.slice(5, 7)) };
  const start = first ? { year: Number(toKigaliIsoDate(first.date).slice(0, 4)), month: Number(toKigaliIsoDate(first.date).slice(5, 7)) } : current;
  const users = new Map((await prisma.user.findMany({ where: { id: { in: closed.map((c) => c.closedById).filter((x): x is string => Boolean(x)) } }, select: { id: true, fullName: true, username: true } })).map((u) => [u.id, u.fullName || u.username]));
  const byLabel = new Map(closed.map((c) => [label(c.year, c.month), c]));
  const entries = new Map(counts.map((c) => [c.ym, Number(c.n)]));
  const out: PeriodDto[] = [];
  for (let year = start.year, month = start.month; year < current.year || (year === current.year && month <= current.month); month += 1) {
    if (month > 12) {
      month = 1;
      year += 1;
      if (year > current.year) break;
    }
    const key = label(year, month);
    const row = byLabel.get(key);
    const ended = year < current.year || (year === current.year && month < current.month);
    out.push({
      period: key,
      year,
      month,
      status: row ? 'CLOSED' : 'OPEN',
      closedAt: row?.closedAt?.toISOString() ?? null,
      closedBy: row?.closedById ? (users.get(row.closedById) ?? null) : null,
      entryCount: entries.get(key) ?? 0,
      closable: !row && ended,
    });
  }
  return out.reverse();
}

/** Closes a finished month. Final: a closed month takes no more entries and never reopens. */
export async function closePeriod(period: string, ctx: { companyId: string; userId: string; ip?: string }): Promise<PeriodDto> {
  const [year, month] = period.split('-').map(Number) as [number, number];
  const todayIso = toKigaliIsoDate(new Date());
  if (year > Number(todayIso.slice(0, 4)) || (year === Number(todayIso.slice(0, 4)) && month >= Number(todayIso.slice(5, 7)))) {
    throw new AppError(422, 'PERIOD_NOT_ENDED', 'A month can be closed only after it has ended', { period });
  }
  try {
    await prisma.$transaction(async (tx) => {
      const created = await tx.fiscalPeriod.create({ data: { companyId: ctx.companyId, year, month, status: 'CLOSED', closedAt: new Date(), closedById: ctx.userId } });
      await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'FiscalPeriod', entityId: created.id, before: { period, status: 'OPEN' }, after: { period, status: 'CLOSED' }, ip: ctx.ip });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new AppError(409, 'PERIOD_ALREADY_CLOSED', `The period ${period} is already closed`, { period });
    throw error;
  }
  return (await listPeriods(ctx)).find((p) => p.period === period)!;
}
