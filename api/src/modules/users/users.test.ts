import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { passwordSchema } from '@cmsr/shared';
import { assertNotLastAdmin, generateTemporaryPassword } from './users.service.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createTestUser>>;
let branchId: string;
let cashierRoleId: string;
let adminRoleId: string;
let companyId: string;

const uniqueName = (base: string) => `${base}-${randomUUID().slice(0, 8)}`;

beforeAll(async () => {
  const setup = await createTestCompany('USERS TEST LTD');
  admin = setup.admin;
  companyId = setup.company.id;
  branchId = setup.hq.id;
  cashierRoleId = setup.roles.Cashier;
  adminRoleId = setup.roles.Admin;
});
afterAll(() => prisma.$disconnect());

async function newUser(overrides: Record<string, unknown> = {}) {
  const username = uniqueName('user');
  const response = await request(app)
    .post('/api/v1/users')
    .set(admin.auth)
    .send({ username, fullName: 'Claire Cashier', password: 'Secret123', pin: '1234', roleId: cashierRoleId, branchIds: [branchId], ...overrides })
    .expect(201);
  return response.body as { id: string; username: string };
}

describe('users', () => {
  it('creates a user who can sign in and unlock with the PIN; hashes are never audited', async () => {
    const created = await newUser();
    const login = await request(app).post('/api/v1/auth/login').send({ username: created.username, password: 'Secret123' }).expect(200);
    await request(app).post('/api/v1/auth/pin-unlock').set('authorization', `Bearer ${login.body.accessToken}`).send({ pin: '1234' }).expect(200);

    const detail = await request(app).get(`/api/v1/users/${created.id}`).set(admin.auth).expect(200);
    expect(detail.body).toMatchObject({ roleName: 'Cashier', active: true, hasPin: true, branches: [{ id: branchId, name: 'USERS TEST LTD HQ', bhfId: '00' }] });
    expect(JSON.stringify(detail.body)).not.toMatch(/hash/i);

    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'User', entityId: created.id, action: 'CREATE' } });
    expect(JSON.stringify(log.after)).not.toMatch(/\$argon2/);
  });

  it('validates input and rejects a taken username, unknown role or branch', async () => {
    const bad = await request(app).post('/api/v1/users').set(admin.auth).send({ username: 'x', password: 'short', roleId: cashierRoleId, branchIds: [] }).expect(400);
    expect(Object.keys(bad.body.error.details.fieldErrors).sort()).toEqual(['branchIds', 'fullName', 'password', 'username']);

    const { username } = await newUser();
    const taken = await request(app).post('/api/v1/users').set(admin.auth).send({ username, fullName: 'X', password: 'Secret123', roleId: cashierRoleId, branchIds: [branchId] }).expect(409);
    expect(taken.body.error.code).toBe('USERNAME_TAKEN');

    const missing = randomUUID();
    const role = await request(app).post('/api/v1/users').set(admin.auth).send({ username: uniqueName('u'), fullName: 'X', password: 'Secret123', roleId: missing, branchIds: [branchId] }).expect(422);
    expect(role.body.error.code).toBe('ROLE_NOT_FOUND');
    const branch = await request(app).post('/api/v1/users').set(admin.auth).send({ username: uniqueName('u'), fullName: 'X', password: 'Secret123', roleId: cashierRoleId, branchIds: [missing] }).expect(422);
    expect(branch.body.error.code).toBe('BRANCH_NOT_FOUND');

    // RRA userId holds at most 20 characters; PINs are 4-6 digits; a full name is required (userNm).
    const long = await request(app)
      .post('/api/v1/users')
      .set(admin.auth)
      .send({ username: 'a'.repeat(21), fullName: 'Long Name', password: 'Secret123', pin: '1234567', roleId: cashierRoleId, branchIds: [branchId] })
      .expect(400);
    expect(Object.keys(long.body.error.details.fieldErrors).sort()).toEqual(['pin', 'username']);
    const twenty = await newUser({ username: `u${randomUUID().replace(/-/g, '').slice(0, 19)}` });
    expect(twenty.username).toHaveLength(20);
    const noName = await request(app).post('/api/v1/users').set(admin.auth).send({ username: uniqueName('u'), password: 'letters', roleId: cashierRoleId, branchIds: [branchId] }).expect(400);
    expect(Object.keys(noName.body.error.details.fieldErrors).sort()).toEqual(['fullName', 'password']);
    const phone = await request(app).post('/api/v1/users').set(admin.auth).send({ username: uniqueName('u'), fullName: 'P', phone: '12ab', password: 'Secret123', roleId: cashierRoleId, branchIds: [branchId] }).expect(400);
    expect(Object.keys(phone.body.error.details.fieldErrors)).toEqual(['phone']);

    const email = `${uniqueName('mail')}@example.com`;
    await newUser({ email });
    const emailTaken = await request(app).post('/api/v1/users').set(admin.auth).send({ username: uniqueName('u'), fullName: 'E', email, password: 'Secret123', roleId: cashierRoleId, branchIds: [branchId] }).expect(409);
    expect(emailTaken.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('generates temporary passwords that meet the password rules', () => {
    const samples = Array.from({ length: 200 }, () => generateTemporaryPassword());
    expect(samples.every((value) => passwordSchema.safeParse(value).success && value.length === 10)).toBe(true);
    expect(new Set(samples).size).toBe(samples.length);
  });

  it('deactivates a user: their token stops working and their sessions are revoked', async () => {
    const created = await newUser();
    const login = await request(app).post('/api/v1/auth/login').send({ username: created.username, password: 'Secret123' }).expect(200);
    const bearer = { authorization: `Bearer ${login.body.accessToken}` };
    await request(app).get('/api/v1/auth/me').set(bearer).expect(200);

    await request(app).put(`/api/v1/users/${created.id}`).set(admin.auth).send({ fullName: 'Claire Cashier', roleId: cashierRoleId, branchIds: [branchId], active: false }).expect(200);
    await request(app).get('/api/v1/auth/me').set(bearer).expect(401);
    expect(await prisma.refreshToken.count({ where: { userId: created.id, revokedAt: null } })).toBe(0);
  });

  it('resets a password to a one-time temporary password the user must then change', async () => {
    const created = await newUser();
    await prisma.user.update({ where: { id: created.id }, data: { lockedUntil: new Date(Date.now() + 60_000) } });
    const locked = await request(app).get(`/api/v1/users/${created.id}`).set(admin.auth).expect(200);
    expect(locked.body.lockedUntil).not.toBeNull();

    const reset = await request(app).post(`/api/v1/users/${created.id}/reset-password`).set(admin.auth).expect(200);
    expect(reset.headers['cache-control']).toBe('no-store');
    expect(reset.body.user).toMatchObject({ lockedUntil: null, mustChangePassword: true });
    const temporary = reset.body.temporaryPassword as string;
    expect(passwordSchema.safeParse(temporary).success).toBe(true);
    await request(app).post('/api/v1/auth/login').send({ username: created.username, password: 'Secret123' }).expect(401);
    const audit = await prisma.auditLog.findMany({ where: { entity: 'User', entityId: created.id } });
    expect(JSON.stringify(audit.map(({ before, after, reason }) => ({ before, after, reason })))).not.toContain(temporary);

    const login = await request(app).post('/api/v1/auth/login').send({ username: created.username, password: temporary }).expect(200);
    expect(login.body.user.mustChangePassword).toBe(true);
    const bearer = { authorization: `Bearer ${login.body.accessToken}` };
    expect((await request(app).get('/api/v1/auth/me').set(bearer).expect(200)).body.mustChangePassword).toBe(true);
    const wrong = await request(app).post('/api/v1/auth/password/change').set(bearer).send({ currentPassword: 'nope', newPassword: 'Changed123' }).expect(400);
    expect(wrong.body.error.details.fieldErrors.currentPassword).toBeDefined();
    await request(app).post('/api/v1/auth/password/change').set(bearer).send({ currentPassword: temporary, newPassword: 'Changed123' }).expect(200);
    expect((await request(app).get('/api/v1/auth/me').set(bearer).expect(200)).body.mustChangePassword).toBe(false);
    await request(app).post('/api/v1/auth/login').send({ username: created.username, password: 'Changed123' }).expect(200);
  });

  it('sets or removes the PIN', async () => {
    const created = await newUser();

    const noPin = await request(app).put(`/api/v1/users/${created.id}/pin`).set(admin.auth).send({ pin: null }).expect(200);
    expect(noPin.body.hasPin).toBe(false);
    await request(app).put(`/api/v1/users/${created.id}/pin`).set(admin.auth).send({ pin: '12' }).expect(400);
  });

  it('protects the last active Admin and the signed-in user', async () => {
    const self = await request(app).put(`/api/v1/users/${admin.user.id}`).set(admin.auth).send({ fullName: 'Admin', roleId: adminRoleId, branchIds: [branchId], active: false }).expect(409);
    expect(self.body.error.code).toBe('CANNOT_DEACTIVATE_SELF');

    // Other tests share this database, so the "only Admin left" state exists only inside a rolled-back transaction.
    const sole = await newUser({ roleId: adminRoleId });
    const include = { role: { select: { name: true } }, branches: { select: { branchId: true } } } as const;
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.user.updateMany({ where: { id: { not: sole.id }, companyId, role: { name: 'Admin' } }, data: { active: false } });
        const row = await tx.user.findUniqueOrThrow({ where: { id: sole.id }, include });
        await assertNotLastAdmin(tx, row, { roleName: 'Cashier', active: true });
      }),
    ).rejects.toMatchObject({ code: 'LAST_ADMIN' });

    // With other active Admins the same change is allowed.
    const demoted = await request(app).put(`/api/v1/users/${sole.id}`).set(admin.auth).send({ fullName: 'Former Admin', roleId: cashierRoleId, branchIds: [branchId], active: true }).expect(200);
    expect(demoted.body.roleName).toBe('Cashier');
  });

  it('lists with pagination, search and status filters', async () => {
    const marker = uniqueName('zebedee');
    const created = await newUser({ fullName: `Searchable ${marker}` });
    const page = await request(app).get('/api/v1/users').query({ search: marker.toUpperCase(), pageSize: 5 }).set(admin.auth).expect(200);
    expect(page.body).toMatchObject({ page: 1, pageSize: 5, total: 1 });
    expect(page.body.data[0].id).toBe(created.id);

    const byQ = await request(app).get('/api/v1/users').query({ q: marker }).set(admin.auth).expect(200);
    expect(byQ.body.data.map((user: { id: string }) => user.id)).toEqual([created.id]);
    const byRole = await request(app).get('/api/v1/users').query({ q: marker, roleId: adminRoleId }).set(admin.auth).expect(200);
    expect(byRole.body.total).toBe(0);

    const inactive = await request(app).get('/api/v1/users').query({ status: 'inactive' }).set(admin.auth).expect(200);
    expect(inactive.body.data.every((user: { active: boolean }) => !user.active)).toBe(true);
    const activeOnly = await request(app).get('/api/v1/users').query({ active: 'true' }).set(admin.auth).expect(200);
    expect(activeOnly.body.data.every((user: { active: boolean }) => user.active)).toBe(true);
    await request(app).get('/api/v1/users').query({ pageSize: 500 }).set(admin.auth).expect(400);
  });

  it('is read-only for the Auditor and closed to the Cashier', async () => {
    const auditor = await createTestUser({ role: 'Auditor', companyId });
    await request(app).get('/api/v1/users').set(auditor.auth).expect(200);
    await request(app).get('/api/v1/users/options').set(auditor.auth).expect(200);
    await request(app).post('/api/v1/users').set(auditor.auth).send({}).expect(403);
    const cashier = await createTestUser({ role: 'Cashier' });
    await request(app).get('/api/v1/users').set(cashier.auth).expect(403);
  });
});
