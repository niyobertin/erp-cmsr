import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  ADMIN_ROLE_NAME,
  type ResetPasswordResultDto,
  type UserDto,
  type UserListDto,
  type UserOptionsDto,
  type createUserSchema,
  type listUsersQuerySchema,
  type updateUserSchema,
} from '@cmsr/shared';
import type { z } from 'zod';
import * as auditService from '../../lib/auditService.js';
import { hashPassword, revokeAllUserRefreshTokens } from '../../lib/authService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';
import { enqueueUserBackup, rraSyncStates } from './users.sync.js';

export type ServiceContext = TenantContext;
type Tx = Prisma.TransactionClient;
type CreateUser = z.output<typeof createUserSchema>;
type UpdateUser = z.output<typeof updateUserSchema>;
type ListQuery = z.output<typeof listUsersQuerySchema>;

const userInclude = { role: { select: { name: true } }, branches: { select: { branchId: true } } } as const;
type UserRow = Prisma.UserGetPayload<{ include: typeof userInclude }>;

/** Only the branches of the user's own company are shown; other assignments grant nothing (requireAuth). */
async function toDtos(db: Tx | typeof prisma, users: UserRow[]): Promise<UserDto[]> {
  const ids = [...new Set(users.flatMap((user) => user.branches.map((row) => row.branchId)))];
  const branches = await db.branch.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, bhfId: true, companyId: true } });
  const byId = new Map(branches.map((branch) => [branch.id, branch]));
  const sync = await rraSyncStates(db, users);
  return users.map((user) => ({
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    phone: user.phone,
    email: user.email,
    roleId: user.roleId,
    roleName: user.role?.name ?? null,
    active: user.active,
    mustChangePassword: user.mustChangePassword,
    rraSync: sync.get(user.id) ?? 'NOT_SYNCED',
    syncedToRraAt: user.syncedToRraAt?.toISOString() ?? null,
    lockedUntil: user.lockedUntil && user.lockedUntil > new Date() ? user.lockedUntil.toISOString() : null,
    hasPin: user.posPinHash !== null,
    branches: user.branches
      .filter((row) => byId.get(row.branchId)?.companyId === user.companyId)
      .map((row) => ({ id: row.branchId, name: byId.get(row.branchId)?.name ?? null, bhfId: byId.get(row.branchId)?.bhfId ?? null }))
      .sort((a, b) => (a.bhfId ?? '').localeCompare(b.bhfId ?? '')),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  }));
}

/** Audit snapshot: never the password or PIN hashes, only whether a PIN is set. */
function snapshot(user: UserRow) {
  return {
    username: user.username,
    fullName: user.fullName,
    phone: user.phone,
    email: user.email,
    role: user.role?.name ?? null,
    active: user.active,
    hasPin: user.posPinHash !== null,
    branchIds: user.branches.map((row) => row.branchId).sort(),
  };
}

/** Users of another company answer 404, like users that do not exist. */
async function loadUser(db: Tx, id: string, ctx: ServiceContext): Promise<UserRow> {
  const user = await db.user.findFirst({ where: { id, companyId: companyFilter(ctx) }, include: userInclude });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  return user;
}

/** The role and every branch must belong to the caller's company. */
async function assertRoleAndBranches(db: Tx, companyId: string, roleId: string, branchIds: string[]): Promise<string> {
  const role = await db.role.findFirst({ where: { id: roleId, companyId }, select: { name: true } });
  if (!role) throw new AppError(422, 'ROLE_NOT_FOUND', 'The selected role does not exist');
  const found = await db.branch.findMany({ where: { id: { in: branchIds }, companyId, active: true }, select: { id: true } });
  if (found.length !== branchIds.length) throw new AppError(422, 'BRANCH_NOT_FOUND', 'A selected branch does not exist or is inactive');
  return role.name;
}

/** The last active Admin can be neither deactivated nor moved to another role (nobody could manage the system). */
export async function assertNotLastAdmin(db: Tx, user: UserRow, next: { roleName: string; active: boolean }) {
  const losesAdmin = user.role?.name === ADMIN_ROLE_NAME && user.active && (next.roleName !== ADMIN_ROLE_NAME || !next.active);
  if (!losesAdmin) return;
  const otherAdmins = await db.user.count({
    where: { id: { not: user.id }, companyId: user.companyId, active: true, role: { name: ADMIN_ROLE_NAME } },
  });
  if (otherAdmins === 0) throw new AppError(409, 'LAST_ADMIN', 'This is the last active Admin. Make another user Admin first.');
}

export async function listUsers(query: ListQuery, ctx: ServiceContext): Promise<UserListDto> {
  const now = new Date();
  const text = query.q ?? query.search;
  const where: Prisma.UserWhereInput = {
    companyId: companyFilter(ctx),
    ...(text
      ? {
          OR: (['username', 'fullName', 'phone', 'email'] as const).map((field) => ({ [field]: { contains: text, mode: 'insensitive' as const } })),
        }
      : {}),
    ...(query.roleId ? { roleId: query.roleId } : {}),
    ...(query.active !== undefined ? { active: query.active } : {}),
    ...(query.status === 'active' ? { active: true } : {}),
    ...(query.status === 'inactive' ? { active: false } : {}),
    ...(query.status === 'locked' ? { lockedUntil: { gt: now } } : {}),
  };
  const [total, users] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      include: userInclude,
      orderBy: [{ active: 'desc' }, { username: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { data: await toDtos(prisma, users), page: query.page, pageSize: query.pageSize, total };
}

export async function getUser(id: string, ctx: ServiceContext): Promise<UserDto> {
  const user = await prisma.user.findFirst({ where: { id, companyId: companyFilter(ctx) }, include: userInclude });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
  return (await toDtos(prisma, [user]))[0]!;
}

export async function getOptions(ctx: ServiceContext): Promise<UserOptionsDto> {
  const companyId = companyFilter(ctx);
  const [roles, branches] = await Promise.all([
    prisma.role.findMany({ where: { companyId }, select: { id: true, name: true, isSystem: true }, orderBy: [{ isSystem: 'desc' }, { name: 'asc' }] }),
    prisma.branch.findMany({ where: { companyId, active: true }, include: { company: { select: { legalName: true } } }, orderBy: [{ companyId: 'asc' }, { bhfId: 'asc' }] }),
  ]);
  return {
    roles,
    branches: branches.map((branch) => ({ id: branch.id, name: branch.name, bhfId: branch.bhfId, companyName: branch.company.legalName })),
  };
}

export async function createUser(input: CreateUser, ctx: ServiceContext): Promise<UserDto> {
  const companyId = requireCompany(ctx);
  // Hash outside the transaction: argon2 is deliberately slow.
  const passwordHash = await hashPassword(input.password);
  const posPinHash = input.pin ? await hashPassword(input.pin) : null;
  try {
    return await prisma.$transaction(async (tx) => {
      await assertRoleAndBranches(tx, companyId, input.roleId, input.branchIds);
      const user = await tx.user.create({
        data: {
          companyId,
          username: input.username,
          fullName: input.fullName,
          phone: input.phone ?? null,
          ...emailData(input.email),
          passwordHash,
          posPinHash,
          roleId: input.roleId,
          branches: { createMany: { data: input.branchIds.map((branchId) => ({ branchId })) } },
        },
        include: userInclude,
      });
      await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'User', entityId: user.id, after: snapshot(user), ip: ctx.ip });
      await enqueueUserBackup(tx, { userId: user.id, actorId: ctx.userId });
      return dtoOf(tx, user.id);
    });
  } catch (error) {
    throw uniqueViolation(error);
  }
}

export async function updateUser(id: string, input: UpdateUser, ctx: ServiceContext): Promise<UserDto> {
  if (id === ctx.userId && !input.active) throw new AppError(409, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own account');
  const companyId = requireCompany(ctx);
  const result = await prisma.$transaction(async (tx) => {
    const before = await loadUser(tx, id, ctx);
    const roleName = await assertRoleAndBranches(tx, companyId, input.roleId, input.branchIds);
    await assertNotLastAdmin(tx, before, { roleName, active: input.active });

    await tx.userBranch.deleteMany({ where: { userId: id } });
    const after = await tx.user.update({
      where: { id },
      data: {
        fullName: input.fullName,
        phone: input.phone ?? null,
        ...(input.email !== (before.email ?? undefined) ? emailData(input.email) : {}),
        roleId: input.roleId,
        active: input.active,
        branches: { createMany: { data: input.branchIds.map((branchId) => ({ branchId })) } },
      },
      include: userInclude,
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'User',
      entityId: id,
      before: snapshot(before),
      after: snapshot(after),
      ip: ctx.ip,
    });
    await enqueueUserBackup(tx, { userId: id, actorId: ctx.userId, removedBranchIds: before.branches.map((row) => row.branchId) });
    return { dto: await dtoOf(tx, id), deactivated: before.active && !after.active };
  }).catch((error: unknown) => {
    throw uniqueViolation(error);
  });
  // A deactivated user is signed out everywhere (requireAuth already rejects them on the next request).
  if (result.deactivated) await revokeAllUserRefreshTokens(id);
  return result.dto;
}

/**
 * Gives the user a one-time temporary password (returned once, stored only as a hash), unlocks the
 * account, requires a new password at next sign-in and signs the user out of every device. The new
 * hash is backed up to RRA like any other change of the account.
 */
export async function resetPassword(id: string, ctx: ServiceContext): Promise<ResetPasswordResultDto> {
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);
  const user = await prisma.$transaction(async (tx) => {
    await loadUser(tx, id, ctx);
    await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null } });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'User', entityId: id, reason: 'Password reset (temporary password)', ip: ctx.ip });
    await enqueueUserBackup(tx, { userId: id, actorId: ctx.userId });
    return dtoOf(tx, id);
  });
  await revokeAllUserRefreshTokens(id);
  return { user, temporaryPassword };
}

/** No look-alike characters (0/O, 1/l/I). Always holds a letter and a digit, as passwordSchema needs. */
const TEMP_LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
const TEMP_DIGITS = '23456789';
export function generateTemporaryPassword(length = 10): string {
  const all = TEMP_LETTERS + TEMP_DIGITS;
  const chars = [TEMP_LETTERS[randomInt(TEMP_LETTERS.length)]!, TEMP_DIGITS[randomInt(TEMP_DIGITS.length)]!];
  while (chars.length < length) chars.push(all[randomInt(all.length)]!);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

async function dtoOf(tx: Tx, id: string): Promise<UserDto> {
  const user = await tx.user.findUniqueOrThrow({ where: { id }, include: userInclude });
  return (await toDtos(tx, [user]))[0]!;
}

/**
 * An email typed by an administrator counts as verified: staff accounts must not be stopped by an
 * email code at sign-in (only self-registered accounts prove their address).
 */
function emailData(email: string | undefined) {
  return email ? { email, emailVerifiedAt: new Date() } : { email: null, emailVerifiedAt: null };
}

function uniqueViolation(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    const target = JSON.stringify(error.meta?.target ?? '');
    return target.includes('email')
      ? new AppError(409, 'EMAIL_TAKEN', 'This email address is already used')
      : new AppError(409, 'USERNAME_TAKEN', 'This username is already used');
  }
  return error;
}

export async function setPin(id: string, pin: string | null, ctx: ServiceContext): Promise<UserDto> {
  const posPinHash = pin ? await hashPassword(pin) : null;
  return prisma.$transaction(async (tx) => {
    const before = await loadUser(tx, id, ctx);
    const user = await tx.user.update({ where: { id }, data: { posPinHash }, include: userInclude });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'User',
      entityId: id,
      before: { hasPin: before.posPinHash !== null },
      after: { hasPin: posPinHash !== null },
      reason: pin ? 'POS PIN set' : 'POS PIN removed',
      ip: ctx.ip,
    });
    return (await toDtos(tx, [user]))[0]!;
  });
}
