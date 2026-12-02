import { randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createUser } from '../lib/authService.js';
import { prisma } from '../lib/prisma.js';
import { testOutbox } from '../lib/mailer.js';

const app = createApp();
afterAll(() => prisma.$disconnect());
beforeEach(() => {
  testOutbox.length = 0;
});

const PASSWORD = 'Secret123';
const unique = () => randomUUID().slice(0, 8);

function newAccount() {
  const id = unique();
  return { fullName: 'Aline Uwase', email: `aline.${id}@example.com`, username: `aline-${id}`, password: PASSWORD };
}

/** The 6-digit code in the last email sent to this address. */
function lastCode(to: string): string {
  const mail = [...testOutbox].reverse().find((message) => message.to === to);
  const code = mail?.text.match(/\b(\d{6})\b/)?.[1];
  if (!code) throw new Error(`No code emailed to ${to}`);
  return code;
}

/** Lets the next code be requested immediately (skips the one-minute resend cooldown). */
async function skipCooldown(email: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.authCode.updateMany({ where: { userId: user.id }, data: { createdAt: new Date(Date.now() - 120_000) } });
}

async function signUpAndVerify() {
  const account = newAccount();
  const signup = await request(app).post('/api/v1/auth/signup').send(account).expect(201);
  const verified = await request(app)
    .post('/api/v1/auth/verify-email')
    .send({ challengeToken: signup.body.challengeToken, code: lastCode(account.email) })
    .expect(200);
  return { account, accessToken: verified.body.accessToken as string };
}

const organisation = () => ({
  tin: String(randomInt(100_000_000, 999_999_999)),
  legalName: 'Uwase Trading Ltd',
  tradeName: 'Uwase Shop',
  addressLine1: 'KG 11 Ave',
  addressLine2: 'Gasabo',
  addressLine3: 'Kigali',
  branchName: 'Head office',
});

describe('self sign-up with email verification', () => {
  it('creates an account without role or branch and emails a code', async () => {
    const account = newAccount();
    const response = await request(app).post('/api/v1/auth/signup').send(account).expect(201);

    expect(response.body).toMatchObject({ status: 'VERIFICATION_REQUIRED', resendAfter: 60 });
    expect(response.body.email).toMatch(/^a\*+@example\.com$/);
    expect(response.headers['set-cookie']).toBeUndefined();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
    expect(user).toMatchObject({ username: account.username, roleId: null, emailVerifiedAt: null });
    expect(testOutbox.at(-1)?.to).toBe(account.email);
    const stored = await prisma.authCode.findFirstOrThrow({ where: { userId: user.id } });
    expect(stored.codeHash).not.toContain(lastCode(account.email));
  });

  it('rejects a taken username or email', async () => {
    const account = newAccount();
    await request(app).post('/api/v1/auth/signup').send(account).expect(201);
    const sameUsername = await request(app).post('/api/v1/auth/signup').send({ ...newAccount(), username: account.username });
    expect(sameUsername.status).toBe(409);
    expect(sameUsername.body.error.code).toBe('USERNAME_TAKEN');
    const sameEmail = await request(app).post('/api/v1/auth/signup').send({ ...newAccount(), email: account.email.toUpperCase() });
    expect(sameEmail.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('asks for the code at first sign-in and only signs in after verification', async () => {
    const account = newAccount();
    await request(app).post('/api/v1/auth/signup').send(account).expect(201);

    const login = await request(app).post('/api/v1/auth/login').send({ username: account.username, password: PASSWORD }).expect(200);
    expect(login.body.status).toBe('VERIFICATION_REQUIRED');
    expect(login.body.accessToken).toBeUndefined();
    // The challenge is not an access token.
    await request(app).get('/api/v1/auth/me').set('authorization', `Bearer ${login.body.challengeToken}`).expect(401);

    const verified = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ challengeToken: login.body.challengeToken, code: lastCode(account.email) })
      .expect(200);
    expect(verified.body).toMatchObject({ status: 'OK', user: { username: account.username } });
    expect(verified.headers['set-cookie']?.[0]).toContain('refreshToken=');

    const again = await request(app).post('/api/v1/auth/login').send({ username: account.username, password: PASSWORD }).expect(200);
    expect(again.body.status).toBe('OK');
  });

  it('counts wrong codes and kills the code after five', async () => {
    const account = newAccount();
    const signup = await request(app).post('/api/v1/auth/signup').send(account).expect(201);
    const good = lastCode(account.email);
    const wrong = good === '000000' ? '111111' : '000000';
    const send = (code: string) => request(app).post('/api/v1/auth/verify-email').send({ challengeToken: signup.body.challengeToken, code });

    const first = await send(wrong);
    expect(first.status).toBe(400);
    expect(first.body.error).toMatchObject({ code: 'CODE_INVALID', details: { attemptsLeft: 4 } });
    for (let i = 0; i < 3; i += 1) await send(wrong).expect(400);
    expect((await send(wrong)).body.error.code).toBe('CODE_ATTEMPTS_EXCEEDED');
    expect((await send(good)).body.error.code).toBe('CODE_ATTEMPTS_EXCEEDED');
  });

  it('resends a code after the cooldown and the old code stops working', async () => {
    const account = newAccount();
    const signup = await request(app).post('/api/v1/auth/signup').send(account).expect(201);
    const first = lastCode(account.email);
    const challengeToken = signup.body.challengeToken as string;

    const tooSoon = await request(app).post('/api/v1/auth/verify-email/resend').send({ challengeToken });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.error.code).toBe('CODE_RESEND_TOO_SOON');

    await skipCooldown(account.email);
    await request(app).post('/api/v1/auth/verify-email/resend').send({ challengeToken }).expect(200);
    const second = lastCode(account.email);
    if (first !== second) {
      await request(app).post('/api/v1/auth/verify-email').send({ challengeToken, code: first }).expect(400);
    }
    await request(app).post('/api/v1/auth/verify-email').send({ challengeToken, code: second }).expect(200);
  });

  it('rejects an expired code and a forged challenge', async () => {
    const account = newAccount();
    const signup = await request(app).post('/api/v1/auth/signup').send(account).expect(201);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
    await prisma.authCode.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ challengeToken: signup.body.challengeToken, code: lastCode(account.email) });
    expect(expired.body.error.code).toBe('CODE_EXPIRED');

    const forged = await request(app).post('/api/v1/auth/verify-email').send({ challengeToken: 'not-a-token', code: '123456' });
    expect(forged.status).toBe(401);
    expect(forged.body.error.code).toBe('CHALLENGE_INVALID');
  });

  it('does not ask users created by an administrator (no email) for a code', async () => {
    const username = `staff-${unique()}`;
    await createUser({ username, password: PASSWORD });
    const login = await request(app).post('/api/v1/auth/login').send({ username, password: PASSWORD }).expect(200);
    expect(login.body.status).toBe('OK');
  });
});

describe('password reset by email', () => {
  it('answers the same for unknown emails and sends nothing', async () => {
    const response = await request(app).post('/api/v1/auth/password/forgot').send({ email: `nobody.${unique()}@example.com` }).expect(200);
    expect(response.body.message).toMatch(/If an account uses this email/);
    expect(testOutbox).toHaveLength(0);
  });

  it('resets the password with the emailed code, unlocks and signs out everywhere', async () => {
    const { account } = await signUpAndVerify();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + 600_000) } });

    await request(app).post('/api/v1/auth/password/forgot').send({ email: account.email }).expect(200);
    expect(testOutbox.at(-1)?.subject).toMatch(/Reset your/);
    const code = lastCode(account.email);

    const weak = await request(app).post('/api/v1/auth/password/reset').send({ email: account.email, code, password: 'short' });
    expect(weak.status).toBe(400);

    await request(app).post('/api/v1/auth/password/reset').send({ email: account.email, code, password: 'NewSecret456' }).expect(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.lockedUntil).toBeNull();
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);

    await request(app).post('/api/v1/auth/login').send({ username: account.username, password: PASSWORD }).expect(401);
    const login = await request(app).post('/api/v1/auth/login').send({ username: account.username, password: 'NewSecret456' }).expect(200);
    expect(login.body.status).toBe('OK');
    // The code is single-use.
    const reuse = await request(app).post('/api/v1/auth/password/reset').send({ email: account.email, code, password: 'Another789' });
    expect(reuse.body.error.code).toBe('CODE_INVALID');
  });
});

describe('first organisation after sign-up', () => {
  it('creates company + HQ branch and makes the user its Admin', async () => {
    const { accessToken } = await signUpAndVerify();
    const auth = { authorization: `Bearer ${accessToken}` };
    const before = await request(app).get('/api/v1/auth/me').set(auth).expect(200);
    expect(before.body).toMatchObject({ roleId: null, branchIds: [], permissions: [] });

    const input = organisation();
    const created = await request(app).post('/api/v1/auth/organisation').set(auth).send(input).expect(201);
    expect(created.body.company).toMatchObject({ tin: input.tin, legalName: input.legalName, branchCount: 1 });
    expect(created.body.branch).toMatchObject({ bhfId: '00', isHq: true, name: 'Head office' });

    const me = await request(app).get('/api/v1/auth/me').set('authorization', `Bearer ${created.body.accessToken}`).expect(200);
    expect(me.body).toMatchObject({ roleName: 'Admin', activeBranchId: created.body.branch.id });
    expect(me.body.permissions).toContain('settings.manage');

    const second = await request(app).post('/api/v1/auth/organisation').set(auth).send(organisation());
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('ORGANISATION_EXISTS');
  });

  it('is refused to users who already have a role', async () => {
    const username = `cashier-${unique()}`;
    const cashierRole = await prisma.role.findFirstOrThrow({ where: { name: 'Cashier', companyId: null } });
    await createUser({ username, password: PASSWORD, roleId: cashierRole.id });
    const login = await request(app).post('/api/v1/auth/login').send({ username, password: PASSWORD }).expect(200);
    const response = await request(app)
      .post('/api/v1/auth/organisation')
      .set('authorization', `Bearer ${login.body.accessToken}`)
      .send(organisation());
    expect(response.status).toBe(409);
  });

  it('requires a signed-in user', async () => {
    await request(app).post('/api/v1/auth/organisation').send(organisation()).expect(401);
  });
});
