import { createHash, randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { prisma } from './prisma.js';

export const ACCESS_TOKEN_TTL = '15m';
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MS = 15 * 60 * 1000;

export type AccessTokenPayload = { sub: string; role: string | null; branchIds: string[]; activeBranchId: string };

/* ---------- Argon2id (passwords and PINs) ---------- */

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

/* ---------- Access tokens (JWT) ---------- */

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, { expiresIn: ACCESS_TOKEN_TTL });
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET);
    if (typeof decoded === 'string' || typeof decoded.sub !== 'string') return null;
    return decoded as unknown as AccessTokenPayload;
  } catch {
    return null;
  }
}

/** Builds the access-token payload for a user: role, assigned branches and the active branch. */
export async function accessPayloadFor(
  user: { id: string; roleId: string | null },
  preferredBranchId?: string,
): Promise<AccessTokenPayload> {
  const branchIds = await getUserBranchIds(user.id);
  const activeBranchId = preferredBranchId && branchIds.includes(preferredBranchId) ? preferredBranchId : (branchIds[0] ?? '');
  return { sub: user.id, role: user.roleId, branchIds, activeBranchId };
}

export async function getUserBranchIds(userId: string): Promise<string[]> {
  const rows = await prisma.userBranch.findMany({ where: { userId }, select: { branchId: true }, orderBy: { branchId: 'asc' } });
  return rows.map((row) => row.branchId);
}

/* ---------- Refresh tokens (opaque, only the SHA-256 hash is stored) ---------- */

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function newRefreshToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('hex');
  return { token, tokenHash: hashRefreshToken(token) };
}

export async function issueRefreshToken(params: {
  userId: string;
  familyId?: string;
  persistent?: boolean;
  ip?: string;
  userAgent?: string;
}): Promise<{ token: string; id: string }> {
  const { token, tokenHash } = newRefreshToken();
  const row = await prisma.refreshToken.create({
    data: {
      userId: params.userId,
      tokenHash,
      familyId: params.familyId ?? randomUUID(),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      persistent: params.persistent ?? true,
      ip: params.ip,
      userAgent: params.userAgent,
    },
  });
  return { token, id: row.id };
}

export function findRefreshToken(token: string) {
  return prisma.refreshToken.findFirst({ where: { tokenHash: hashRefreshToken(token) } });
}

export function revokeRefreshToken(id: string, replacedById?: string) {
  return prisma.refreshToken.update({ where: { id }, data: { revokedAt: new Date(), replacedById } });
}

export function revokeRefreshFamily(familyId: string) {
  return prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
}

export function revokeAllUserRefreshTokens(userId: string) {
  return prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}

/* ---------- Users ---------- */

export function findUserByUsername(username: string) {
  return prisma.user.findUnique({ where: { username } });
}

export function findUserById(id: string) {
  return prisma.user.findUnique({ where: { id } });
}

/** User with role name and assigned branches, as requireAuth needs it. */
export function findUserForRequest(id: string) {
  return prisma.user.findUnique({
    where: { id },
    include: { role: { select: { name: true } }, branches: { select: { branchId: true }, orderBy: { branchId: 'asc' } } },
  });
}

export async function createUser(params: {
  username: string;
  fullName?: string;
  password: string;
  pin?: string;
  roleId?: string;
}) {
  return prisma.user.create({
    data: {
      username: params.username,
      fullName: params.fullName,
      passwordHash: await hashPassword(params.password),
      posPinHash: params.pin ? await hashPassword(params.pin) : undefined,
      roleId: params.roleId,
    },
  });
}

export async function registerFailedLogin(userId: string): Promise<{ locked: boolean }> {
  const user = await prisma.user.update({ where: { id: userId }, data: { failedLogins: { increment: 1 } } });
  if (user.failedLogins >= MAX_FAILED_LOGINS) {
    await prisma.user.update({
      where: { id: userId },
      data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCKOUT_MS) },
    });
    return { locked: true };
  }
  return { locked: false };
}

export function registerSuccessfulLogin(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
}
