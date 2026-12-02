/**
 * Tenant isolation e2e: two companies, each with an Admin. Neither may see or change the other's
 * companies, branches, devices, users, roles or settings. Ids of the other company answer 404 (never
 * 403), so a caller cannot even confirm that the id exists.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { prisma } from './lib/prisma.js';
import { createTestCompany, createTestUser } from './test/helpers.js';

const app = createApp();

type Tenant = Awaited<ReturnType<typeof createTestCompany>> & { deviceId: string; userId: string; customRoleId: string };
let a: Tenant;
let b: Tenant;

async function tenant(name: string): Promise<Tenant> {
  const setup = await createTestCompany(name);
  const device = await prisma.device.create({ data: { branchId: setup.hq.id, deviceSerial: `dvc-${name}`, vsdcBaseUrl: 'http://127.0.0.1:1' } });
  const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
  const role = await request(app)
    .post('/api/v1/roles')
    .set(setup.admin.auth)
    .send({ name: 'Supervisor', permissions: ['sales.create'] })
    .expect(201);
  return { ...setup, deviceId: device.id, userId: cashier.user.id, customRoleId: role.body.id as string };
}

const ids = (body: { data: { id: string }[] }) => body.data.map((row) => row.id);

beforeAll(async () => {
  a = await tenant('ALPHA LTD');
  b = await tenant('BRAVO LTD');
});
afterAll(() => prisma.$disconnect());

describe('tenant isolation: reads', () => {
  it('lists only the caller\'s company', async () => {
    const list = await request(app).get('/api/v1/companies').set(a.admin.auth).expect(200);
    expect(ids(list.body)).toEqual([a.company.id]);
    await request(app).get(`/api/v1/companies/${a.company.id}`).set(a.admin.auth).expect(200);
    await request(app).get(`/api/v1/companies/${b.company.id}`).set(a.admin.auth).expect(404);
  });

  it('hides the other company\'s branches and devices', async () => {
    const own = await request(app).get(`/api/v1/companies/${a.company.id}/branches`).set(a.admin.auth).expect(200);
    expect(ids(own.body)).toEqual([a.hq.id]);
    await request(app).get(`/api/v1/companies/${b.company.id}/branches`).set(a.admin.auth).expect(404);

    const devices = await request(app).get(`/api/v1/branches/${a.hq.id}/devices`).set(a.admin.auth).expect(200);
    expect(ids(devices.body)).toEqual([a.deviceId]);
    await request(app).get(`/api/v1/branches/${b.hq.id}/devices`).set(a.admin.auth).expect(404);
    await request(app).get(`/api/v1/devices/${a.deviceId}`).set(a.admin.auth).expect(200);
    await request(app).get(`/api/v1/devices/${b.deviceId}`).set(a.admin.auth).expect(404);
    await request(app).get('/api/v1/vsdc/health').query({ deviceId: b.deviceId }).set(a.admin.auth).expect(404);
  });

  it('lists only the caller\'s users and rejects the other company\'s user ids', async () => {
    const list = await request(app).get('/api/v1/users').query({ pageSize: 100 }).set(a.admin.auth).expect(200);
    expect(ids(list.body).sort()).toEqual([a.admin.user.id, a.userId].sort());
    expect(list.body.total).toBe(2);
    await request(app).get(`/api/v1/users/${a.userId}`).set(a.admin.auth).expect(200);
    await request(app).get(`/api/v1/users/${b.userId}`).set(a.admin.auth).expect(404);
  });

  it('offers only the caller\'s roles and branches in the user form', async () => {
    const options = await request(app).get('/api/v1/users/options').set(a.admin.auth).expect(200);
    const roleIds = options.body.roles.map((role: { id: string }) => role.id);
    expect(roleIds.sort()).toEqual([...Object.values(a.roles), a.customRoleId].sort());
    expect(options.body.branches).toEqual([{ id: a.hq.id, name: 'ALPHA LTD HQ', bhfId: '00', companyName: 'ALPHA LTD' }]);
  });

  it('lists only the caller\'s roles: each company has its own copy of the default roles', async () => {
    const roles = await request(app).get('/api/v1/roles').set(a.admin.auth).expect(200);
    expect(ids(roles.body).sort()).toEqual([...Object.values(a.roles), a.customRoleId].sort());
    expect(roles.body.data.map((role: { name: string }) => role.name).sort()).toEqual(
      ['Accountant', 'Admin', 'Auditor', 'Cashier', 'Manager', 'StockKeeper', 'Supervisor'],
    );
    expect(a.roles.Cashier).not.toBe(b.roles.Cashier);
  });
});

describe('tenant isolation: writes', () => {
  it('cannot update the other company or add branches to it', async () => {
    const before = await prisma.company.findUniqueOrThrow({ where: { id: b.company.id } });
    const body = { legalName: 'HIJACKED', tradeName: 'Hijacked', addressLine1: 'X' };
    await request(app).put(`/api/v1/companies/${b.company.id}`).set(a.admin.auth).send(body).expect(404);
    await request(app).post(`/api/v1/companies/${b.company.id}/branches`).set(a.admin.auth).send({ bhfId: '05', name: 'Rogue' }).expect(404);
    expect(await prisma.company.findUniqueOrThrow({ where: { id: b.company.id } })).toEqual(before);
    expect(await prisma.branch.count({ where: { companyId: b.company.id } })).toBe(1);
  });

  it('cannot update the other company\'s branch or add or initialize its devices', async () => {
    await request(app).put(`/api/v1/branches/${b.hq.id}`).set(a.admin.auth).send({ name: 'Rogue', active: true }).expect(404);
    await request(app)
      .post(`/api/v1/branches/${b.hq.id}/devices`)
      .set(a.admin.auth)
      .send({ deviceSerial: 'rogue', vsdcBaseUrl: 'http://127.0.0.1:1' })
      .expect(404);
    await request(app).post(`/api/v1/devices/${b.deviceId}/initialize`).set(a.admin.auth).expect(404);
    expect((await prisma.branch.findUniqueOrThrow({ where: { id: b.hq.id } })).name).toBe('BRAVO LTD HQ');
    expect(await prisma.device.count({ where: { branchId: b.hq.id } })).toBe(1);
  });

  it('cannot change, reset or re-PIN the other company\'s users', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: b.userId } });
    await request(app)
      .put(`/api/v1/users/${b.userId}`)
      .set(a.admin.auth)
      .send({ fullName: 'Hijack', roleId: a.roles.Cashier, branchIds: [a.hq.id], active: false })
      .expect(404);
    await request(app).post(`/api/v1/users/${b.userId}/reset-password`).set(a.admin.auth).expect(404);
    await request(app).put(`/api/v1/users/${b.userId}/pin`).set(a.admin.auth).send({ pin: '9999' }).expect(404);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: b.userId } })).toEqual(before);
  });

  it('cannot give its users the other company\'s roles or branches', async () => {
    const user = { username: `cross-${Date.now()}`, fullName: 'Cross Company', password: 'Secret123' };
    const role = await request(app)
      .post('/api/v1/users')
      .set(a.admin.auth)
      .send({ ...user, roleId: b.roles.Cashier, branchIds: [a.hq.id] })
      .expect(422);
    expect(role.body.error.code).toBe('ROLE_NOT_FOUND');
    const branch = await request(app)
      .post('/api/v1/users')
      .set(a.admin.auth)
      .send({ ...user, roleId: a.roles.Cashier, branchIds: [b.hq.id] })
      .expect(422);
    expect(branch.body.error.code).toBe('BRANCH_NOT_FOUND');
    await request(app)
      .put(`/api/v1/users/${a.userId}`)
      .set(a.admin.auth)
      .send({ fullName: 'Cross Company', roleId: a.roles.Cashier, branchIds: [a.hq.id, b.hq.id], active: true })
      .expect(422);

    // A user created by company A belongs to company A.
    const created = await request(app).post('/api/v1/users').set(a.admin.auth).send({ ...user, roleId: a.roles.Cashier, branchIds: [a.hq.id] }).expect(201);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: created.body.id } })).companyId).toBe(a.company.id);
    await request(app).get(`/api/v1/users/${created.body.id}`).set(b.admin.auth).expect(404);
  });

  it('cannot edit the other company\'s roles; editing its own default role leaves the other company\'s copy alone', async () => {
    await request(app).put(`/api/v1/roles/${b.customRoleId}`).set(a.admin.auth).send({ permissions: ['settings.manage'] }).expect(404);
    await request(app).put(`/api/v1/roles/${b.roles.Cashier}`).set(a.admin.auth).send({ permissions: ['settings.manage'] }).expect(404);

    await request(app).put(`/api/v1/roles/${a.roles.Cashier}`).set(a.admin.auth).send({ permissions: ['sales.create'] }).expect(200);
    const bCashier = await prisma.rolePermission.findMany({ where: { roleId: b.roles.Cashier } });
    expect(bCashier.map((row) => row.permissionCode)).toContain('cash.shift');

    // The same custom role name may exist in both companies.
    expect(a.customRoleId).not.toBe(b.customRoleId);
  });

  it('keeps settings per company', async () => {
    await request(app).put('/api/v1/settings/receiptWidth').set(a.admin.auth).send({ value: 58, reason: 'Alpha uses 58 mm' }).expect(200);
    expect((await request(app).get('/api/v1/settings').set(a.admin.auth)).body.data.receiptWidth).toBe(58);
    expect((await request(app).get('/api/v1/settings').set(b.admin.auth)).body.data.receiptWidth).toBe(80);
  });
});

describe('tenant isolation: users without a company', () => {
  it('see nothing and cannot write company data', async () => {
    const loner = await createTestUser({ role: 'Admin' });
    expect((await request(app).get('/api/v1/companies').set(loner.auth).expect(200)).body.data).toEqual([]);
    expect((await request(app).get('/api/v1/users').set(loner.auth).expect(200)).body.total).toBe(0);
    expect((await request(app).get('/api/v1/roles').set(loner.auth).expect(200)).body.data).toEqual([]);
    await request(app).get(`/api/v1/companies/${a.company.id}`).set(loner.auth).expect(404);
    await request(app).get(`/api/v1/devices/${a.deviceId}`).set(loner.auth).expect(404);
    const write = await request(app).post('/api/v1/roles').set(loner.auth).send({ name: 'Ghost', permissions: [] }).expect(403);
    expect(write.body.error.code).toBe('COMPANY_REQUIRED');
    await request(app).put('/api/v1/settings/receiptWidth').set(loner.auth).send({ value: 58, reason: 'Testing' }).expect(403);
  });
});
