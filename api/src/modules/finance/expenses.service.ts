import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import {
  CODE_CLASSES,
  Decimal,
  EXPENSE_ATTACHMENT_MAX_BYTES,
  EXPENSE_ATTACHMENT_TYPES,
  kigaliDayStart,
  type CreateExpense,
  type ExpenseDto,
  type ExpenseListDto,
  type ListExpensesQuery,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { accountingHook } from '../accounting/accounting.hooks.js';
import { ensureChart } from '../accounting/ledger.service.js';
import * as codes from '../rra/codes.service.js';

export type Ctx = { userId: string; companyId: string; branchId: string; ip?: string };

const DAY = 86_400_000;
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const filePath = (id: string) => path.resolve(config.EXPENSE_FILES_DIR, id);

type Row = Prisma.ExpenseGetPayload<object>;
async function toDtos(rows: Row[]): Promise<ExpenseDto[]> {
  const accountIds = [...new Set(rows.map((r) => r.accountId).filter((id): id is string => Boolean(id)))];
  const bankIds = [...new Set(rows.map((r) => r.bankAccountId).filter((id): id is string => Boolean(id)))];
  const userIds = [...new Set(rows.map((r) => r.createdById).filter((id): id is string => Boolean(id)))];
  const [accounts, banks, users] = await Promise.all([
    prisma.account.findMany({ where: { id: { in: accountIds } }, select: { id: true, code: true, name: true } }),
    prisma.bankAccount.findMany({ where: { id: { in: bankIds } }, select: { id: true, name: true } }),
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true, username: true } }),
  ]);
  const account = new Map(accounts.map((a) => [a.id, a]));
  const bank = new Map(banks.map((b) => [b.id, b.name]));
  const user = new Map(users.map((u) => [u.id, u.fullName || u.username]));
  return rows.map((row) => ({
    id: row.id,
    expenseNo: row.expenseNo,
    accountId: row.accountId,
    accountCode: row.accountId ? (account.get(row.accountId)?.code ?? null) : null,
    accountName: row.accountId ? (account.get(row.accountId)?.name ?? null) : null,
    amount: d2(row.amount.toString()),
    methodCd: row.methodCd,
    bankAccountId: row.bankAccountId,
    bankAccountName: row.bankAccountId ? (bank.get(row.bankAccountId) ?? null) : null,
    payee: row.payee,
    description: row.description,
    spentAt: row.spentAt.toISOString(),
    attachment: row.attachmentName ? { name: row.attachmentName, mime: row.attachmentMime ?? 'application/octet-stream', size: row.attachmentSize ?? 0 } : null,
    createdBy: row.createdById ? (user.get(row.createdById) ?? null) : null,
  }));
}

export async function listExpenses(query: ListExpensesQuery, ctx: { companyId: string }): Promise<ExpenseListDto> {
  const where: Prisma.ExpenseWhereInput = {
    companyId: ctx.companyId,
    ...(query.accountId ? { accountId: query.accountId } : {}),
    ...(query.from || query.to
      ? { spentAt: { ...(query.from ? { gte: kigaliDayStart(query.from) } : {}), ...(query.to ? { lt: new Date(kigaliDayStart(query.to).getTime() + DAY) } : {}) } }
      : {}),
  };
  const [total, rows, sum] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({ where, orderBy: [{ spentAt: 'desc' }, { expenseNo: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.expense.aggregate({ where, _sum: { amount: true } }),
  ]);
  return { data: await toDtos(rows), total, page: query.page, pageSize: query.pageSize, sum: d2((sum._sum.amount ?? 0).toString()) };
}

export async function getExpense(id: string, ctx: { companyId: string }): Promise<ExpenseDto> {
  const row = await prisma.expense.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!row) throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  return (await toDtos([row]))[0]!;
}

/**
 * An expense paid now. One transaction: the expense, its journal entry (Dr expense account / Cr cash or bank) and the
 * audit row. VAT on supplies from EBM suppliers is NOT recorded here: it comes in through purchases (input VAT).
 */
export async function createExpense(input: CreateExpense, ctx: Ctx): Promise<ExpenseDto> {
  const methods = await codes.listCodes(CODE_CLASSES.PAYMENT_METHOD);
  if (methods.length > 0 && !methods.some((m) => m.cd === input.methodCd)) {
    throw new AppError(422, 'PAYMENT_METHOD_INVALID', 'Unknown payment method', { field: 'methodCd' });
  }
  const id = await prisma.$transaction(async (tx) => {
    await ensureChart(tx, ctx.companyId);
    const account = await tx.account.findFirst({ where: { id: input.accountId, companyId: ctx.companyId } });
    if (!account) throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Expense account not found', { field: 'accountId' });
    if (account.type !== 'EXPENSE') throw new AppError(422, 'ACCOUNT_NOT_EXPENSE', `${account.code} ${account.name} is not an expense account`, { field: 'accountId' });
    if (!account.active) throw new AppError(422, 'ACCOUNT_INACTIVE', `Account ${account.code} is deactivated`, { field: 'accountId' });
    if (input.bankAccountId) {
      const bank = await tx.bankAccount.findFirst({ where: { id: input.bankAccountId, companyId: ctx.companyId, active: true } });
      if (!bank) throw new AppError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Bank account not found', { field: 'bankAccountId' });
    }
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`expense:${ctx.branchId}`}))`;
    const last = await tx.$queryRaw<{ n: number }[]>`SELECT COALESCE(MAX(NULLIF(regexp_replace("expenseNo", '\\D', '', 'g'), '')::int), 0) AS n FROM "Expense" WHERE "branchId" = ${ctx.branchId}::uuid`;
    const expenseNo = `EXP-${String((last[0]?.n ?? 0) + 1).padStart(4, '0')}`;
    const row = await tx.expense.create({
      data: {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        expenseNo,
        description: input.description,
        amount: d2(input.amount),
        spentAt: input.paidAt ? kigaliDayStart(input.paidAt) : new Date(),
        accountId: account.id,
        methodCd: input.methodCd,
        bankAccountId: input.bankAccountId ?? null,
        payee: input.payee || null,
        createdById: ctx.userId,
      },
    });
    await accountingHook.postExpense(tx, row.id);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'Expense',
      entityId: row.id,
      after: { expenseNo, account: account.code, amount: d2(input.amount), methodCd: input.methodCd, description: input.description },
      ip: ctx.ip,
    });
    return row.id;
  });
  return getExpense(id, ctx);
}

/** Receipt scan of an expense (PDF, JPG or PNG, up to 5 MB). Replacing it is audited; the old file is kept under its hash. */
export async function attachFile(id: string, file: { buffer: Buffer; mime: string; name: string }, ctx: Ctx): Promise<ExpenseDto> {
  const row = await prisma.expense.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!row) throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  if (!(EXPENSE_ATTACHMENT_TYPES as readonly string[]).includes(file.mime)) {
    throw new AppError(415, 'ATTACHMENT_TYPE_NOT_ALLOWED', 'Attach a PDF, JPG or PNG file');
  }
  if (file.buffer.length === 0) throw new AppError(422, 'ATTACHMENT_EMPTY', 'The file is empty');
  if (file.buffer.length > EXPENSE_ATTACHMENT_MAX_BYTES) throw new AppError(413, 'ATTACHMENT_TOO_LARGE', 'The file is larger than 5 MB');
  const sha = createHash('sha256').update(file.buffer).digest('hex');
  await mkdir(path.resolve(config.EXPENSE_FILES_DIR), { recursive: true });
  await writeFile(`${filePath(id)}.${sha.slice(0, 12)}`, file.buffer);
  await writeFile(filePath(id), file.buffer);
  await prisma.$transaction(async (tx) => {
    await tx.expense.update({
      where: { id },
      data: { attachmentName: file.name.slice(0, 200), attachmentMime: file.mime, attachmentSize: file.buffer.length, attachmentSha256: sha },
    });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Expense', entityId: id, before: { attachment: row.attachmentSha256 }, after: { attachment: sha, name: file.name, size: file.buffer.length }, ip: ctx.ip });
  });
  return getExpense(id, ctx);
}

export async function readAttachment(id: string, ctx: { companyId: string }): Promise<{ buffer: Buffer; mime: string; name: string }> {
  const row = await prisma.expense.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!row?.attachmentName) throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'This expense has no attachment');
  return { buffer: await readFile(filePath(id)), mime: row.attachmentMime ?? 'application/octet-stream', name: row.attachmentName };
}
