import { Prisma } from '@prisma/client';
import type { BankAccount } from '@prisma/client';
import type { BankAccountDto, BankAccountInput } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';

type Ctx = { userId: string; companyId: string; ip?: string };

const toDto = (row: BankAccount): BankAccountDto => ({
  id: row.id,
  name: row.name,
  bankName: row.bankName,
  accountId: row.accountId,
  active: row.active,
  createdAt: row.createdAt.toISOString(),
});

const nameTaken = () => new AppError(409, 'BANK_ACCOUNT_NAME_TAKEN', 'Another bank account already has this name', { field: 'name' });

export async function listBankAccounts(ctx: { companyId: string }, includeInactive: boolean): Promise<BankAccountDto[]> {
  const rows = await prisma.bankAccount.findMany({
    where: { companyId: ctx.companyId, ...(includeInactive ? {} : { active: true }) },
    orderBy: { name: 'asc' },
  });
  return rows.map(toDto);
}

async function find(id: string, companyId: string): Promise<BankAccount> {
  const row = await prisma.bankAccount.findFirst({ where: { id, companyId } });
  if (!row) throw new AppError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Bank account not found');
  return row;
}

export async function createBankAccount(input: BankAccountInput, ctx: Ctx): Promise<BankAccountDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.bankAccount.create({ data: { companyId: ctx.companyId, ...input } });
      await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'BankAccount', entityId: row.id, after: input, ip: ctx.ip });
      return toDto(row);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw nameTaken();
    throw error;
  }
}

export async function updateBankAccount(id: string, input: BankAccountInput, ctx: Ctx): Promise<BankAccountDto> {
  const before = await find(id, ctx.companyId);
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.bankAccount.update({ where: { id }, data: input });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'BankAccount',
        entityId: id,
        before: { name: before.name, bankName: before.bankName, accountId: before.accountId },
        after: input,
        ip: ctx.ip,
      });
      return toDto(row);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw nameTaken();
    throw error;
  }
}

/** Bank accounts are deactivated, never deleted: payments keep pointing at them. */
export async function setBankAccountActive(id: string, active: boolean, ctx: Ctx): Promise<BankAccountDto> {
  const before = await find(id, ctx.companyId);
  return prisma.$transaction(async (tx) => {
    const row = await tx.bankAccount.update({ where: { id }, data: { active } });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'BankAccount', entityId: id, before: { active: before.active }, after: { active }, ip: ctx.ip });
    return toDto(row);
  });
}
