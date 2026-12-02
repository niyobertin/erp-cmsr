import { createHmac, randomInt } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { hashPassword, verifyPassword } from './authService.js';
import { config } from './config.js';
import { AppError } from './errors.js';
import { prisma } from './prisma.js';

/** Email one-time codes: account verification at first sign-in, and password reset. */
export type AuthCodePurpose = 'VERIFY_EMAIL' | 'PASSWORD_RESET';

export const CODE_TTL_MINUTES = 10;
export const CODE_MAX_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;
const CHALLENGE_TTL = '30m';
const CHALLENGE_AUDIENCE = 'email-verification';

/** Six random digits from the CSPRNG, zero-padded. */
export function generateCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** Seconds until the user may get another code of this purpose (0 when allowed now). */
export async function resendWaitSeconds(userId: string, purpose: AuthCodePurpose): Promise<number> {
  const last = await prisma.authCode.findFirst({ where: { userId, purpose }, orderBy: { createdAt: 'desc' } });
  if (!last) return 0;
  const elapsed = (Date.now() - last.createdAt.getTime()) / 1000;
  return Math.max(0, Math.ceil(RESEND_COOLDOWN_SECONDS - elapsed));
}

/**
 * Creates a new code and returns it in clear text (to be emailed, never logged or stored).
 * Earlier unused codes of the same purpose stop working. Throws 429 inside the resend cooldown.
 */
export async function issueCode(userId: string, purpose: AuthCodePurpose): Promise<string> {
  const wait = await resendWaitSeconds(userId, purpose);
  if (wait > 0) {
    throw new AppError(429, 'CODE_RESEND_TOO_SOON', `Wait ${wait} seconds before requesting a new code`, { retryAfter: wait });
  }
  const code = generateCode();
  const codeHash = await hashPassword(code);
  await prisma.$transaction([
    prisma.authCode.updateMany({ where: { userId, purpose, consumedAt: null }, data: { consumedAt: new Date() } }),
    prisma.authCode.create({
      data: { userId, purpose, codeHash, expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60_000) },
    }),
  ]);
  return code;
}

/**
 * Checks a code and marks it used. Wrong codes count; after CODE_MAX_ATTEMPTS the code is dead and a
 * new one must be requested. Errors: 400 CODE_INVALID, 400 CODE_EXPIRED, 429 CODE_ATTEMPTS_EXCEEDED.
 */
export async function consumeCode(userId: string, purpose: AuthCodePurpose, code: string): Promise<void> {
  const current = await prisma.authCode.findFirst({
    where: { userId, purpose, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!current) throw new AppError(400, 'CODE_INVALID', 'The code is not valid. Request a new one.');
  if (current.expiresAt <= new Date()) throw new AppError(400, 'CODE_EXPIRED', 'The code has expired. Request a new one.');
  if (current.attempts >= CODE_MAX_ATTEMPTS) {
    throw new AppError(429, 'CODE_ATTEMPTS_EXCEEDED', 'Too many wrong codes. Request a new one.');
  }

  if (!(await verifyPassword(code, current.codeHash))) {
    const updated = await prisma.authCode.update({ where: { id: current.id }, data: { attempts: { increment: 1 } } });
    const left = CODE_MAX_ATTEMPTS - updated.attempts;
    if (left <= 0) throw new AppError(429, 'CODE_ATTEMPTS_EXCEEDED', 'Too many wrong codes. Request a new one.');
    throw new AppError(400, 'CODE_INVALID', `Wrong code. ${left} ${left === 1 ? 'attempt' : 'attempts'} left.`, { attemptsLeft: left });
  }

  // Conditional update: two concurrent requests with the right code cannot both succeed.
  const { count } = await prisma.authCode.updateMany({
    where: { id: current.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (count !== 1) throw new AppError(400, 'CODE_INVALID', 'The code is not valid. Request a new one.');
}

/* ---------- Verification challenge (names the account between password check and OTP) ---------- */

// Own signing key, so a challenge can never pass as an access token (those use JWT_ACCESS_SECRET).
const challengeKey = () => createHmac('sha256', config.JWT_REFRESH_SECRET).update(CHALLENGE_AUDIENCE).digest();

export function signVerificationChallenge(userId: string): string {
  return jwt.sign({ purpose: 'verify-email' }, challengeKey(), {
    subject: userId,
    audience: CHALLENGE_AUDIENCE,
    expiresIn: CHALLENGE_TTL,
  });
}

export function verifyVerificationChallenge(token: string): string {
  try {
    const decoded = jwt.verify(token, challengeKey(), { audience: CHALLENGE_AUDIENCE });
    if (typeof decoded === 'string' || typeof decoded.sub !== 'string') throw new Error('bad challenge');
    return decoded.sub;
  } catch {
    throw new AppError(401, 'CHALLENGE_INVALID', 'The verification session has expired. Sign in again.');
  }
}

/** j***@example.com */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(3, local.length - 1))}@${domain}`;
}
