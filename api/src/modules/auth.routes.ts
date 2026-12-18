import { Router } from 'express';
import type { CookieOptions, Request, Response } from 'express';
import type { User } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  changePasswordSchema,
  createOrganisationSchema,
  forgotPasswordSchema,
  loginSchema,
  overrideRequestSchema,
  pinSchema,
  resendCodeSchema,
  resetPasswordWithCodeSchema,
  signupSchema,
  verifyEmailSchema,
  type CurrentUserDto,
  type LoginSuccessResponse,
  type VerificationRequiredResponse,
} from '@cmsr/shared';
import * as auditService from '../lib/auditService.js';
import {
  CODE_TTL_MINUTES,
  consumeCode,
  issueCode,
  maskEmail,
  resendWaitSeconds,
  signVerificationChallenge,
  verifyVerificationChallenge,
} from '../lib/authCodes.js';
import {
  REFRESH_TOKEN_TTL_MS,
  accessPayloadFor,
  findRefreshToken,
  findUserById,
  findUserByUsername,
  hashPassword,
  issueRefreshToken,
  registerFailedLogin,
  registerSuccessfulLogin,
  revokeAllUserRefreshTokens,
  revokeRefreshFamily,
  revokeRefreshToken,
  signAccessToken,
  verifyPassword,
} from '../lib/authService.js';
import { config } from '../lib/config.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { passwordResetEmail, sendMail, verificationEmail } from '../lib/mailer.js';
import { getRolePermissions } from '../lib/permissionCache.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { createOrganisation } from './organisation/organisation.service.js';
import { issueOverride } from './sales/overrides.service.js';
import { enqueueUserBackup } from './users/users.sync.js';

const REFRESH_COOKIE = 'refreshToken';
const COOKIE_PATH = '/api/v1/auth';

function clearOptions(): CookieOptions {
  const { maxAge: _maxAge, ...rest } = cookieOptions(true);
  return rest;
}

/** persistent=false gives a session cookie (no maxAge) that the browser drops when it closes. */
function cookieOptions(persistent: boolean): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: config.COOKIE_SAME_SITE,
    path: COOKIE_PATH,
    ...(persistent ? { maxAge: REFRESH_TOKEN_TTL_MS } : {}),
  };
}

function readRefreshCookie(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function recordAuthEvent(
  req: Request,
  action: auditService.AuditAction,
  entityId: string,
  userId: string | undefined,
  reason?: string,
) {
  return auditService.record(prisma, { userId, action, entity: 'User', entityId, reason, ip: req.ip });
}

const invalidCredentials = () => new AppError(401, 'CREDENTIALS_INVALID', 'Invalid username or password');
const displayName = (user: Pick<User, 'fullName' | 'username'>) => user.fullName ?? user.username;

/** Completes a sign-in: refresh cookie + access token. */
async function signIn(req: Request, res: Response, user: User, rememberMe: boolean, method: string): Promise<LoginSuccessResponse> {
  await registerSuccessfulLogin(user.id);
  const refresh = await issueRefreshToken({ userId: user.id, persistent: rememberMe, ip: req.ip, userAgent: req.get('User-Agent') });
  await recordAuthEvent(req, 'LOGIN', user.id, user.id, method);
  res.cookie(REFRESH_COOKIE, refresh.token, cookieOptions(rememberMe));
  return {
    status: 'OK',
    accessToken: signAccessToken(await accessPayloadFor(user)),
    user: { id: user.id, username: user.username, fullName: user.fullName, roleId: user.roleId, mustChangePassword: user.mustChangePassword },
  };
}

/**
 * Emails a verification code (unless one was sent within the cooldown) and returns the challenge the
 * client needs to submit the code. A mail failure is logged; the user can ask for a new code.
 */
async function startEmailVerification(user: User & { email: string }): Promise<VerificationRequiredResponse> {
  let resendAfter = await resendWaitSeconds(user.id, 'VERIFY_EMAIL');
  if (resendAfter === 0) {
    const code = await issueCode(user.id, 'VERIFY_EMAIL');
    resendAfter = 60;
    try {
      await sendMail(verificationEmail(user.email, displayName(user), code, CODE_TTL_MINUTES));
    } catch (error) {
      logger.error({ err: error, userId: user.id }, 'verification email failed');
    }
  }
  return { status: 'VERIFICATION_REQUIRED', challengeToken: signVerificationChallenge(user.id), email: maskEmail(user.email), resendAfter };
}

const needsEmailVerification = (user: User): user is User & { email: string } => Boolean(user.email) && !user.emailVerifiedAt;

const router = Router();

/* ---------- POST /auth/signup ---------- */
router.post('/signup', validate({ body: signupSchema }), async (req: Request, res: Response) => {
  const body = req.body as z.output<typeof signupSchema>;
  const [byUsername, byEmail] = await Promise.all([
    prisma.user.findUnique({ where: { username: body.username }, select: { id: true } }),
    prisma.user.findUnique({ where: { email: body.email }, select: { id: true } }),
  ]);
  if (byUsername) throw new AppError(409, 'USERNAME_TAKEN', 'This username is already taken', { field: 'username' });
  if (byEmail) throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists', { field: 'email' });

  let user: User;
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { username: body.username, fullName: body.fullName, email: body.email, passwordHash: await hashPassword(body.password) },
      });
      await auditService.record(tx, {
        userId: created.id,
        action: 'CREATE',
        entity: 'User',
        entityId: created.id,
        after: { username: created.username, fullName: created.fullName, email: created.email },
        reason: 'SELF_SIGNUP',
        ip: req.ip,
      });
      return created;
    });
  } catch (error) {
    // Lost a race with another sign-up for the same username or email.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'ACCOUNT_EXISTS', 'An account with this username or email already exists');
    }
    throw error;
  }
  res.status(201).json(await startEmailVerification(user as User & { email: string }));
});

/* ---------- POST /auth/login ---------- */
router.post('/login', validate({ body: loginSchema }), async (req: Request, res: Response) => {
  const { username, password, rememberMe } = req.body as z.infer<typeof loginSchema>;
  const user = await findUserByUsername(username.toLowerCase());

  if (!user) {
    await recordAuthEvent(req, 'LOGIN_FAILED', username, undefined, 'USER_NOT_FOUND');
    throw invalidCredentials();
  }
  if (!user.active) {
    await recordAuthEvent(req, 'LOGIN_FAILED', user.id, user.id, 'ACCOUNT_DISABLED');
    throw new AppError(401, 'ACCOUNT_DISABLED', 'Account disabled');
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await recordAuthEvent(req, 'LOGIN_FAILED', user.id, user.id, 'ACCOUNT_LOCKED');
    throw new AppError(423, 'ACCOUNT_LOCKED', 'Account locked, try again later');
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    const { locked } = await registerFailedLogin(user.id);
    await recordAuthEvent(req, 'LOGIN_FAILED', user.id, user.id, locked ? 'PASSWORD_INVALID_LOCKED' : 'PASSWORD_INVALID');
    throw invalidCredentials();
  }

  // First sign-in of a self-registered account: prove the email first. No tokens yet.
  if (needsEmailVerification(user)) {
    res.json(await startEmailVerification(user));
    return;
  }
  res.json(await signIn(req, res, user, rememberMe, 'PASSWORD'));
});

/* ---------- POST /auth/verify-email (OTP, completes the sign-in) ---------- */
router.post('/verify-email', validate({ body: verifyEmailSchema }), async (req: Request, res: Response) => {
  const { challengeToken, code, rememberMe } = req.body as z.output<typeof verifyEmailSchema>;
  const userId = verifyVerificationChallenge(challengeToken);
  const user = await findUserById(userId);
  if (!user || !user.active) throw new AppError(401, 'CHALLENGE_INVALID', 'The verification session has expired. Sign in again.');

  if (!user.emailVerifiedAt) {
    await consumeCode(user.id, 'VERIFY_EMAIL', code);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
      await auditService.record(tx, {
        userId: user.id,
        action: 'UPDATE',
        entity: 'User',
        entityId: user.id,
        after: { emailVerified: true },
        reason: 'EMAIL_VERIFIED',
        ip: req.ip,
      });
    });
  }
  res.json(await signIn(req, res, user, rememberMe, 'EMAIL_OTP'));
});

/* ---------- POST /auth/verify-email/resend ---------- */
router.post('/verify-email/resend', validate({ body: resendCodeSchema }), async (req: Request, res: Response) => {
  const { challengeToken } = req.body as z.output<typeof resendCodeSchema>;
  const user = await findUserById(verifyVerificationChallenge(challengeToken));
  if (!user || !user.active || !needsEmailVerification(user)) {
    throw new AppError(409, 'ALREADY_VERIFIED', 'This account does not need verification. Sign in again.');
  }
  const code = await issueCode(user.id, 'VERIFY_EMAIL');
  await sendMail(verificationEmail(user.email, displayName(user), code, CODE_TTL_MINUTES)).catch((error: unknown) => {
    logger.error({ err: error, userId: user.id }, 'verification email failed');
    throw new AppError(502, 'EMAIL_SEND_FAILED', 'The email could not be sent. Try again in a moment.');
  });
  const body: VerificationRequiredResponse = { status: 'VERIFICATION_REQUIRED', challengeToken, email: maskEmail(user.email), resendAfter: 60 };
  res.json(body);
});

/* ---------- POST /auth/password/forgot ---------- */
const FORGOT_MESSAGE = 'If an account uses this email, a reset code is on its way.';

router.post('/password/forgot', validate({ body: forgotPasswordSchema }), async (req: Request, res: Response) => {
  const { email } = req.body as z.output<typeof forgotPasswordSchema>;
  const user = await prisma.user.findUnique({ where: { email } });
  // Same answer whether or not the account exists, so the endpoint cannot be used to find accounts.
  if (user?.active && (await resendWaitSeconds(user.id, 'PASSWORD_RESET')) === 0) {
    const code = await issueCode(user.id, 'PASSWORD_RESET');
    try {
      await sendMail(passwordResetEmail(email, displayName(user), code, CODE_TTL_MINUTES));
    } catch (error) {
      logger.error({ err: error, userId: user.id }, 'password reset email failed');
    }
    await recordAuthEvent(req, 'UPDATE', user.id, undefined, 'PASSWORD_RESET_REQUESTED');
  }
  res.json({ message: FORGOT_MESSAGE });
});

/* ---------- POST /auth/password/reset ---------- */
router.post('/password/reset', validate({ body: resetPasswordWithCodeSchema }), async (req: Request, res: Response) => {
  const { email, code, password } = req.body as z.output<typeof resetPasswordWithCodeSchema>;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.active) throw new AppError(400, 'CODE_INVALID', 'The code is not valid. Request a new one.');
  await consumeCode(user.id, 'PASSWORD_RESET', code);

  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      // Receiving the code proves the email address, and the reset also lifts a lockout.
      data: { passwordHash, mustChangePassword: false, failedLogins: 0, lockedUntil: null, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
    });
    await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await auditService.record(tx, {
      userId: user.id,
      action: 'UPDATE',
      entity: 'User',
      entityId: user.id,
      after: { password: 'changed' },
      reason: 'PASSWORD_RESET_BY_EMAIL',
      ip: req.ip,
    });
    // RRA keeps the password hash of every account (CMSR-24).
    await enqueueUserBackup(tx, { userId: user.id, actorId: user.id });
  });
  res.json({ message: 'Password changed. Sign in with your new password.' });
});

/* ---------- POST /auth/password/change (signed-in user; required after an administrator reset) ---------- */
router.post('/password/change', requireAuth, validate({ body: changePasswordSchema }), async (req: Request, res: Response) => {
  const { currentPassword, newPassword } = req.body as z.output<typeof changePasswordSchema>;
  const user = await findUserById(req.user!.id);
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in again');
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    const { locked } = await registerFailedLogin(user.id);
    await recordAuthEvent(req, 'LOGIN_FAILED', user.id, user.id, locked ? 'PASSWORD_INVALID_LOCKED' : 'PASSWORD_CHANGE_INVALID');
    throw new AppError(400, 'VALIDATION_ERROR', 'Validation failed', { fieldErrors: { currentPassword: ['The current password is not correct'] } });
  }
  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } });
    await auditService.record(tx, {
      userId: user.id,
      action: 'UPDATE',
      entity: 'User',
      entityId: user.id,
      after: { password: 'changed' },
      reason: 'PASSWORD_CHANGED_BY_USER',
      ip: req.ip,
    });
    await enqueueUserBackup(tx, { userId: user.id, actorId: user.id });
  });
  res.json({ message: 'Password changed.' });
});

/* ---------- POST /auth/organisation (first organisation after self sign-up) ---------- */
router.post('/organisation', requireAuth, validate({ body: createOrganisationSchema }), async (req: Request, res: Response) => {
  const result = await createOrganisation(req.body as z.output<typeof createOrganisationSchema>, { userId: req.user!.id, companyId: req.user!.companyId, ip: req.ip });
  // New token: it now carries the Admin role and the head-office branch.
  const user = await findUserById(req.user!.id);
  res.status(201).json({ ...result, accessToken: signAccessToken(await accessPayloadFor(user!, result.branch.id)) });
});

/* ---------- POST /auth/refresh (rotating, with reuse detection) ---------- */
router.post('/refresh', async (req: Request, res: Response) => {
  const token = readRefreshCookie(req);
  if (!token) throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh token missing');

  const stored = await findRefreshToken(token);
  if (!stored || stored.expiresAt <= new Date()) {
    res.clearCookie(REFRESH_COOKIE, clearOptions());
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
  }
  if (stored.revokedAt) {
    // A rotated token was presented again: treat the whole family as stolen.
    await revokeRefreshFamily(stored.familyId);
    await recordAuthEvent(req, 'LOGIN_FAILED', stored.userId, stored.userId, 'REFRESH_TOKEN_REUSE');
    res.clearCookie(REFRESH_COOKIE, clearOptions());
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
  }

  const user = await findUserById(stored.userId);
  if (!user || !user.active) {
    await revokeAllUserRefreshTokens(stored.userId);
    res.clearCookie(REFRESH_COOKIE, clearOptions());
    throw new AppError(401, 'USER_INACTIVE', 'User inactive');
  }

  const next = await issueRefreshToken({
    userId: user.id,
    familyId: stored.familyId,
    persistent: stored.persistent,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
  });
  await revokeRefreshToken(stored.id, next.id);

  res.cookie(REFRESH_COOKIE, next.token, cookieOptions(stored.persistent));
  res.json({ accessToken: signAccessToken(await accessPayloadFor(user)) });
});

/* ---------- POST /auth/logout ---------- */
router.post('/logout', async (req: Request, res: Response) => {
  const token = readRefreshCookie(req);
  if (token) {
    const stored = await findRefreshToken(token);
    if (stored) {
      await revokeRefreshFamily(stored.familyId);
      await recordAuthEvent(req, 'LOGOUT', stored.userId, stored.userId);
    }
  }
  res.clearCookie(REFRESH_COOKIE, clearOptions());
  res.json({ message: 'Logged out' });
});

/* ---------- POST /auth/pin-unlock ---------- */
router.post('/pin-unlock', requireAuth, validate({ body: pinSchema }), async (req: Request, res: Response) => {
  const { pin } = req.body as z.infer<typeof pinSchema>;
  const user = await findUserById(req.user!.id);
  if (!user?.posPinHash) throw new AppError(422, 'PIN_NOT_SET', 'No POS PIN is set for this user');
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError(423, 'ACCOUNT_LOCKED', 'Account locked, try again later');
  }

  if (!(await verifyPassword(pin, user.posPinHash))) {
    const { locked } = await registerFailedLogin(user.id);
    await recordAuthEvent(req, 'LOGIN_FAILED', user.id, user.id, locked ? 'PIN_INVALID_LOCKED' : 'PIN_INVALID');
    throw new AppError(401, 'PIN_INVALID', 'Invalid PIN');
  }

  await registerSuccessfulLogin(user.id);
  await recordAuthEvent(req, 'LOGIN', user.id, user.id, 'PIN');
  res.json({ accessToken: signAccessToken(await accessPayloadFor(user, req.user!.activeBranchId)) });
});

/* ---------- POST /auth/override (CMSR-40) ---------- */
// A manager allows ONE credit sale above the customer's limit. The signed-in user is the seller at the till;
// the manager types their username and POS PIN. The answer is a short-lived, single-use token.
router.post('/override', requireAuth, validate({ body: overrideRequestSchema }), async (req: Request, res: Response) => {
  if (!req.user!.companyId) throw new AppError(403, 'COMPANY_REQUIRED', 'Create or join an organisation first');
  res.json(
    await issueOverride(req.body as z.infer<typeof overrideRequestSchema>, {
      userId: req.user!.id,
      companyId: req.user!.companyId,
      ip: req.ip,
    }),
  );
});

/* ---------- GET /auth/me ---------- */
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  const current = req.user!;
  const user = await findUserById(current.id);
  const permissions = await getRolePermissions(current.roleId);
  const rows = await prisma.branch.findMany({ where: { id: { in: current.branchIds } }, select: { id: true, name: true, bhfId: true } });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const body: CurrentUserDto = {
    id: current.id,
    username: current.username,
    fullName: user?.fullName ?? null,
    roleId: current.roleId,
    roleName: current.roleName,
    permissions: [...permissions].sort(),
    branchIds: current.branchIds,
    branches: current.branchIds.map((id) => ({ id, name: byId.get(id)?.name ?? null, bhfId: byId.get(id)?.bhfId ?? null })),
    activeBranchId: current.activeBranchId,
    mustChangePassword: user?.mustChangePassword ?? false,
  };
  res.json(body);
});

export const authRouter: Router = router;
