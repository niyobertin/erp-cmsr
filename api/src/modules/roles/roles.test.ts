import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';

const app = createApp();
let admin: Record<string, string>;
let companyId: string;
let branchId: string;

beforeAll(async () => {
  const setup = await createTestCompany('ROLES TEST LTD');
  admin = setup.admin.auth;
  companyId = setup.company.id;
  branchId = setup.hq.id;
});
afterAll(() => prisma.$disconnect());

const uniqueName = (base: string) => `${base}-${randomUUID().slice(0, 8)}`;

describe('GET /api/v1/roles and /permissions', () => {
  it('lists the six default roles and 21 codes for settings.manage', async () => {
    const roles = await request(app).get('/api/v1/roles').set(admin).expect(200);
    const names = roles.body.data.filter((role: { isSystem: boolean }) => role.isSystem).map((role: { name: string }) => role.name);
    expect(names.sort()).toEqual(['Accountant', 'Admin', 'Auditor', 'Cashier', 'Manager', 'StockKeeper']);

    const permissions = await request(app).get('/api/v1/permissions').set(admin).expect(200);
    expect(permissions.body.data).toHaveLength(21);
    expect(permissions.body.data[0]).toMatchObject({ code: 'settings.manage', area: 'settings' });
  });

  it('is forbidden without settings.manage', async () => {
    for (const role of ['Manager', 'Cashier', 'Auditor'] as const) {
      const { auth } = await createTestUser({ role, companyId });
      await request(app).get('/api/v1/roles').set(auth).expect(403);
    }
  });
});

describe('POST/PUT /api/v1/roles', () => {
  it('creates a custom role and records it in the audit log', async () => {
    const name = uniqueName('Supervisor');
    const created = await request(app)
      .post('/api/v1/roles')
      .set(admin)
      .send({ name, description: 'Floor supervisor', permissions: ['sales.refund', 'sales.create', 'sales.create'] })
      .expect(201);
    expect(created.body).toMatchObject({ name, isSystem: false, permissions: ['sales.create', 'sales.refund'], userCount: 0 });

    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'Role', entityId: created.body.id } });
    expect(log).toMatchObject({ action: 'CREATE', after: { name, permissions: ['sales.create', 'sales.refund'] } });
  });

  it('updates permissions, audits before/after, and takes effect immediately', async () => {
    const role = await request(app).post('/api/v1/roles').set(admin).send({ name: uniqueName('Stock'), permissions: [] }).expect(201);
    const member = await createTestUser({ roleId: role.body.id, companyId });
    await request(app).get('/api/v1/roles').set(member.auth).expect(403);

    const updated = await request(app)
      .put(`/api/v1/roles/${role.body.id}`)
      .set(admin)
      .send({ permissions: ['settings.manage'] })
      .expect(200);
    expect(updated.body.permissions).toEqual(['settings.manage']);
    await request(app).get('/api/v1/roles').set(member.auth).expect(200);

    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'Role', entityId: role.body.id, action: 'UPDATE' } });
    expect(log).toMatchObject({ before: { permissions: [] }, after: { permissions: ['settings.manage'] } });
  });

  it('protects the Admin role and default role names', async () => {
    const roles = (await request(app).get('/api/v1/roles').set(admin)).body.data as { id: string; name: string }[];
    const adminRole = roles.find((role) => role.name === 'Admin')!;
    const cashier = roles.find((role) => role.name === 'Cashier')!;

    const locked = await request(app).put(`/api/v1/roles/${adminRole.id}`).set(admin).send({ permissions: [] }).expect(409);
    expect(locked.body.error.code).toBe('ROLE_LOCKED');
    const rename = await request(app)
      .put(`/api/v1/roles/${cashier.id}`)
      .set(admin)
      .send({ name: 'Till', permissions: ['sales.create'] })
      .expect(409);
    expect(rename.body.error.code).toBe('SYSTEM_ROLE_RENAME');
  });

  it('validates input', async () => {
    await request(app).post('/api/v1/roles').set(admin).send({ name: uniqueName('Bad'), permissions: ['sales.nope'] }).expect(400);
    const taken = await request(app).post('/api/v1/roles').set(admin).send({ name: 'Cashier', permissions: [] }).expect(409);
    expect(taken.body.error.code).toBe('ROLE_NAME_TAKEN');
    await request(app).put(`/api/v1/roles/${randomUUID()}`).set(admin).send({ permissions: [] }).expect(404);
    await request(app).put('/api/v1/roles/not-a-uuid').set(admin).send({ permissions: [] }).expect(400);
  });

  it('rejects writes from Auditor and Manager', async () => {
    const auditor = await createTestUser({ role: 'Auditor' });
    const write = await request(app).post('/api/v1/roles').set(auditor.auth).send({ name: uniqueName('X'), permissions: [] }).expect(403);
    expect(write.body.error.code).toBe('READ_ONLY_ROLE');
    const manager = await createTestUser({ role: 'Manager' });
    await request(app).post('/api/v1/roles').set(manager.auth).send({ name: uniqueName('X'), permissions: [] }).expect(403);
  });
});

describe('GET /api/v1/auth/me', () => {
  it('returns the role permissions and branches the frontend needs', async () => {
    const { auth } = await createTestUser({ role: 'Cashier', branchIds: [branchId] });
    const me = await request(app).get('/api/v1/auth/me').set(auth).expect(200);
    expect(me.body).toMatchObject({ roleName: 'Cashier', branchIds: [branchId], activeBranchId: branchId });
    expect(me.body.permissions).toEqual(['cash.movement', 'cash.shift', 'hr.self', 'reports.xz', 'sales.copy', 'sales.create', 'sales.training']);
  });
});
