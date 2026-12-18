import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof createTestUser>>;

/** A user belongs to one company, so every test that creates a company signs in as a new Admin with none. */
const newOwner = () => createTestUser({ role: 'Admin' });

/** A TIN unique to this run (9 digits). */
const uniqueTin = () => String(Math.floor(100_000_000 + Math.random() * 899_999_999));

const companyBody = (tin = uniqueTin()) => ({
  tin,
  legalName: 'KIGALI MART LTD',
  tradeName: 'Kigali Mart',
  addressLine1: 'KN 5 St.',
  addressLine2: 'Gasabo, Jali',
  addressLine3: 'Kigali, Rwanda',
  phone: '',
  email: 'info@kigalimart.rw',
});

beforeAll(async () => {
  admin = await createTestUser({ role: 'Admin' });
});
afterAll(() => prisma.$disconnect());

describe('a company without a TIN, and deleting a company', () => {
  it('registers without a TIN, adds one later, and keeps it when an update leaves it empty', async () => {
    const owner = await newOwner();
    const { tin: _tin, ...noTin } = companyBody();
    const created = await request(app).post('/api/v1/companies').set(owner.auth).send({ ...noTin, tin: '' }).expect(201);
    expect(created.body.tin).toBeNull();
    const tin = uniqueTin();
    const added = await request(app).put(`/api/v1/companies/${created.body.id}`).set(owner.auth).send({ ...noTin, tin }).expect(200);
    expect(added.body.tin).toBe(tin);
    const kept = await request(app).put(`/api/v1/companies/${created.body.id}`).set(owner.auth).send({ ...noTin, tin: '' }).expect(200);
    expect(kept.body.tin).toBe(tin);
  });

  it('refuses a change of TIN once a device is initialized, and refuses to delete that company', async () => {
    const owner = await newOwner();
    const created = await request(app).post('/api/v1/companies').set(owner.auth).send(companyBody()).expect(201);
    const branch = await request(app).post(`/api/v1/companies/${created.body.id}/branches`).set(owner.auth).send({ bhfId: '00', name: 'HQ', active: true }).expect(201);
    await prisma.device.create({ data: { branchId: branch.body.id, deviceSerial: 'SN-1', vsdcBaseUrl: 'http://127.0.0.1:8089', initializedAt: new Date() } });
    const { tin: _tin, ...rest } = companyBody();
    const locked = await request(app).put(`/api/v1/companies/${created.body.id}`).set(owner.auth).send({ ...rest, tin: uniqueTin() }).expect(409);
    expect(locked.body.error.code).toBe('TIN_LOCKED');
    const refused = await request(app).delete(`/api/v1/companies/${created.body.id}`).set(owner.auth).expect(409);
    expect(refused.body.error.code).toBe('ORGANISATION_IN_USE');
  });

  it('deletes an organisation that was never used, with its branches and devices, and keeps its user', async () => {
    const owner = await newOwner();
    const created = await request(app).post('/api/v1/companies').set(owner.auth).send(companyBody()).expect(201);
    const branch = await request(app).post(`/api/v1/companies/${created.body.id}/branches`).set(owner.auth).send({ bhfId: '00', name: 'HQ', active: true }).expect(201);
    await prisma.device.create({ data: { branchId: branch.body.id, deviceSerial: 'SN-2', vsdcBaseUrl: 'http://127.0.0.1:8089' } });
    await request(app).delete(`/api/v1/companies/${created.body.id}`).set(owner.auth).expect(204);
    expect(await prisma.company.count({ where: { id: created.body.id } })).toBe(0);
    expect(await prisma.branch.count({ where: { companyId: created.body.id } })).toBe(0);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: owner.user.id } });
    expect(user.companyId).toBeNull();
  });
});

describe('companies', () => {
  it('creates, reads and updates a company, auditing each change', async () => {
    const admin = await newOwner();
    const created = await request(app).post('/api/v1/companies').set(admin.auth).send(companyBody()).expect(201);
    expect(created.body).toMatchObject({ legalName: 'KIGALI MART LTD', phone: null, currency: 'RWF', vatRegistered: true, branchCount: 0 });

    // The creator joins the company and moves to the company's own copy of the Admin role.
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: admin.user.id }, include: { role: true } });
    expect(owner).toMatchObject({ companyId: created.body.id, role: { name: 'Admin', companyId: created.body.id } });

    const list = await request(app).get('/api/v1/companies').set(admin.auth).expect(200);
    expect(list.body.data.map((company: { id: string }) => company.id)).toEqual([created.body.id]);

    const { tin: _tin, ...update } = companyBody();
    const correctedTin = uniqueTin();
    const updated = await request(app)
      .put(`/api/v1/companies/${created.body.id}`)
      .set(admin.auth)
      .send({ ...update, tradeName: 'Kigali Mart Plus', tin: correctedTin })
      .expect(200);
    expect(updated.body).toMatchObject({ tradeName: 'Kigali Mart Plus', tin: correctedTin });

    const logs = await prisma.auditLog.findMany({ where: { entity: 'Company', entityId: created.body.id }, orderBy: { id: 'asc' } });
    expect(logs.map((log) => log.action)).toEqual(['CREATE', 'UPDATE']);
    expect(logs[1]).toMatchObject({ before: { tradeName: 'Kigali Mart' }, after: { tradeName: 'Kigali Mart Plus' } });
  });

  it('rejects an invalid TIN, missing address lines and a duplicate TIN', async () => {
    const bad = await request(app).post('/api/v1/companies').set(admin.auth).send({ ...companyBody('12345'), addressLine1: '' }).expect(400);
    expect(Object.keys(bad.body.error.details.fieldErrors).sort()).toEqual(['addressLine1', 'tin']);

    const body = companyBody();
    await request(app).post('/api/v1/companies').set(admin.auth).send(body).expect(201);
    const duplicate = await request(app).post('/api/v1/companies').set((await newOwner()).auth).send(body).expect(409);
    expect(duplicate.body.error.code).toBe('COMPANY_TIN_TAKEN');
  });

  it('lets a user create only one company', async () => {
    const owner = await newOwner();
    await request(app).post('/api/v1/companies').set(owner.auth).send(companyBody()).expect(201);
    const second = await request(app).post('/api/v1/companies').set(owner.auth).send(companyBody()).expect(409);
    expect(second.body.error.code).toBe('ORGANISATION_EXISTS');
  });

  it('accepts a company with only address line 1, and clears lines 2 and 3 on update', async () => {
    const admin = await newOwner();
    const { addressLine2: _l2, addressLine3: _l3, ...body } = companyBody();
    const created = await request(app).post('/api/v1/companies').set(admin.auth).send({ ...body, addressLine2: '' }).expect(201);
    expect(created.body).toMatchObject({ addressLine1: body.addressLine1, addressLine2: null, addressLine3: null });

    const full = await request(app).put(`/api/v1/companies/${created.body.id}`).set(admin.auth)
      .send({ ...body, addressLine2: 'Gasabo', addressLine3: 'Kigali' }).expect(200);
    expect(full.body).toMatchObject({ addressLine2: 'Gasabo', addressLine3: 'Kigali' });
    const cleared = await request(app).put(`/api/v1/companies/${created.body.id}`).set(admin.auth)
      .send({ ...body, addressLine2: '', addressLine3: '' }).expect(200);
    expect(cleared.body).toMatchObject({ addressLine2: null, addressLine3: null });
  });

  it('lets the Auditor read but not write, and blocks roles without settings.manage', async () => {
    const auditor = await createTestUser({ role: 'Auditor' });
    await request(app).get('/api/v1/companies').set(auditor.auth).expect(200);
    await request(app).post('/api/v1/companies').set(auditor.auth).send(companyBody()).expect(403);
    const cashier = await createTestUser({ role: 'Cashier' });
    await request(app).get('/api/v1/companies').set(cashier.auth).expect(403);
  });
});

describe('branches', () => {
  it('requires the HQ branch first, then adds branches with unique bhfId', async () => {
    const owner = await createTestUser({ role: 'Admin' });
    const company = await request(app).post('/api/v1/companies').set(owner.auth).send(companyBody()).expect(201);
    const path = `/api/v1/companies/${company.body.id}/branches`;

    const early = await request(app).post(path).set(owner.auth).send({ bhfId: '01', name: 'Remera' }).expect(422);
    expect(early.body.error.code).toBe('HQ_BRANCH_REQUIRED');

    const hq = await request(app).post(path).set(owner.auth).send({ bhfId: '00', name: 'Head office', topMessage: 'Murakaza neza' }).expect(201);
    expect(hq.body).toMatchObject({ isHq: true, bhfId: '00', topMessage: 'Murakaza neza', province: null, deviceCount: 0 });
    // A user with no branch is assigned to the first branch they create.
    expect(await prisma.userBranch.findMany({ where: { userId: owner.user.id } })).toEqual([{ userId: owner.user.id, branchId: hq.body.id }]);

    const remera = await request(app).post(path).set(owner.auth).send({ bhfId: '01', name: 'Remera' }).expect(201);
    expect(remera.body.isHq).toBe(false);
    expect((await prisma.userBranch.count({ where: { userId: owner.user.id } }))).toBe(1);

    const taken = await request(app).post(path).set(owner.auth).send({ bhfId: '01', name: 'Again' }).expect(409);
    expect(taken.body.error.code).toBe('BRANCH_ID_TAKEN');

    const list = await request(app).get(path).set(owner.auth).expect(200);
    expect(list.body.data.map((branch: { bhfId: string }) => branch.bhfId)).toEqual(['00', '01']);
  });

  it('updates a branch, keeps bhfId fixed and refuses to deactivate the HQ', async () => {
    const admin = await newOwner();
    const company = await request(app).post('/api/v1/companies').set(admin.auth).send(companyBody()).expect(201);
    const hq = await request(app).post(`/api/v1/companies/${company.body.id}/branches`).set(admin.auth).send({ bhfId: '00', name: 'HQ' }).expect(201);

    const updated = await request(app)
      .put(`/api/v1/branches/${hq.body.id}`)
      .set(admin.auth)
      .send({ name: 'Head office', district: 'Gasabo', bhfId: '07' })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'Head office', district: 'Gasabo', bhfId: '00' });

    const off = await request(app).put(`/api/v1/branches/${hq.body.id}`).set(admin.auth).send({ name: 'HQ', active: false }).expect(422);
    expect(off.body.error.code).toBe('HQ_BRANCH_REQUIRED');

    const tooLong = await request(app).put(`/api/v1/branches/${hq.body.id}`).set(admin.auth).send({ name: 'HQ', topMessage: 'x'.repeat(21) }).expect(400);
    expect(tooLong.body.error.details.fieldErrors.topMessage).toBeDefined();
  });

  it('answers 404 for an unknown company or branch', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    await request(app).get(`/api/v1/companies/${missing}/branches`).set(admin.auth).expect(404);
    await request(app).put(`/api/v1/branches/${missing}`).set(admin.auth).send({ name: 'X' }).expect(404);
  });
});

describe('GET /auth/me branches', () => {
  it('lists only assigned branches of the user\'s own company', async () => {
    const owner = await createTestUser({ role: 'Admin' });
    const company = await request(app).post('/api/v1/companies').set(owner.auth).send(companyBody()).expect(201);
    const hq = await request(app).post(`/api/v1/companies/${company.body.id}/branches`).set(owner.auth).send({ bhfId: '00', name: 'Head office' }).expect(201);
    const ghost = '00000000-0000-4000-8000-0000000000aa';
    const other = await createTestCompany('OTHER CO LTD');
    await prisma.userBranch.createMany({ data: [ghost, other.hq.id].map((branchId) => ({ userId: owner.user.id, branchId })) });

    // Assignments to a branch that does not exist or belongs to another company grant nothing.
    const me = await request(app).get('/api/v1/auth/me').set(owner.auth).expect(200);
    expect(me.body.branches).toEqual([{ id: hq.body.id, name: 'Head office', bhfId: '00' }]);
    await request(app).get('/api/v1/vsdc/health').set(owner.auth).set('x-branch-id', other.hq.id).expect(403);
  });
});

describe('first-run branch assignment', () => {
  it('assigns the creator when their only assignment points at a branch that does not exist', async () => {
    const owner = await createTestUser({ role: 'Admin', branchIds: ['00000000-0000-4000-8000-0000000000bb'] });
    const company = await request(app).post('/api/v1/companies').set(owner.auth).send(companyBody()).expect(201);
    const hq = await request(app).post(`/api/v1/companies/${company.body.id}/branches`).set(owner.auth).send({ bhfId: '00', name: 'HQ' }).expect(201);
    const assigned = await prisma.userBranch.findMany({ where: { userId: owner.user.id }, select: { branchId: true } });
    expect(assigned.map((row) => row.branchId)).toContain(hq.body.id);
  });
});
