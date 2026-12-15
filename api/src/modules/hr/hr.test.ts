import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { decryptField, encryptField, maskField } from '../../lib/fieldCrypto.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { countLeaveDays } from './leave.service.js';

const app = createApp();
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let viewer: Awaited<ReturnType<typeof createTestUser>>;
let cashier: Awaited<ReturnType<typeof createTestUser>>;
let employeeId: string;
let cashierEmployeeId: string;
const admin = () => setup.admin.auth;
const NATIONAL_ID = '1199880012345678';
const year = new Date().getUTCFullYear() + 1; // a future year: dates are never "today"

beforeAll(async () => {
  setup = await createTestCompany('HR TEST LTD');
  const opts = { companyId: setup.company.id, branchIds: [setup.hq.id] };
  viewer = await createTestUser({ ...opts, roleId: setup.roles.Accountant });
  cashier = await createTestUser({ ...opts, roleId: setup.roles.Cashier });
  const created = await request(app).post('/api/v1/employees').set(admin()).send({ branchId: setup.hq.id, fullName: 'Aline Uwase', nationalId: NATIONAL_ID, hireDate: '2025-01-06', position: 'Accountant' });
  expect(created.status).toBe(201);
  employeeId = created.body.id;
  const own = await request(app).post('/api/v1/employees').set(admin()).send({ branchId: setup.hq.id, fullName: 'Jean Cashier', hireDate: '2025-02-03', position: 'Cashier', userId: cashier.user.id });
  expect(own.status).toBe(201);
  cashierEmployeeId = own.body.id;
});

describe('field encryption (CMSR-74)', () => {
  it('round-trips, uses a fresh IV each time, masks and rejects tampering', () => {
    const a = encryptField(NATIONAL_ID);
    expect(a).not.toContain(NATIONAL_ID);
    expect(encryptField(NATIONAL_ID)).not.toBe(a);
    expect(decryptField(a)).toBe(NATIONAL_ID);
    expect(maskField(NATIONAL_ID)).toBe('••••5678');
    const bytes = Buffer.from(a.slice(3), 'base64');
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    expect(() => decryptField(`v1:${bytes.toString('base64')}`)).toThrow();
  });

  it('stores the ID encrypted, decrypts it for hr.manage only and keeps it out of the audit trail', async () => {
    const row = await prisma.employee.findUniqueOrThrow({ where: { id: employeeId } });
    expect(row.nationalIdEnc).toBeTruthy();
    expect(row.nationalIdEnc).not.toContain(NATIONAL_ID);
    expect(row.nationalIdHint).toBe('5678');
    const asAdmin = await request(app).get(`/api/v1/employees/${employeeId}`).set(admin());
    expect(asAdmin.body.nationalId).toBe(NATIONAL_ID);
    const asViewer = await request(app).get(`/api/v1/employees/${employeeId}`).set(viewer.auth);
    expect(asViewer.status).toBe(200);
    expect(asViewer.body.nationalId).toBeNull();
    expect(asViewer.body.nationalIdMasked).toBe('••••5678');
    expect(JSON.stringify((await request(app).get('/api/v1/employees').set(viewer.auth)).body)).not.toContain(NATIONAL_ID);
    const logs = await prisma.auditLog.findMany({ where: { entity: 'Employee', entityId: employeeId } });
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).not.toContain(NATIONAL_ID);
  });
});

describe('permissions', () => {
  it('lets hr.view read but not write; hr.self reaches only the self-service routes', async () => {
    expect((await request(app).post('/api/v1/departments').set(viewer.auth).send({ name: 'Sales' })).status).toBe(403);
    expect((await request(app).put(`/api/v1/employees/${employeeId}`).set(viewer.auth).send({})).status).toBe(403);
    expect((await request(app).get('/api/v1/departments').set(viewer.auth)).status).toBe(200);
    expect((await request(app).get('/api/v1/employees').set(cashier.auth)).status).toBe(403);
    expect((await request(app).get('/api/v1/employees/me').set(cashier.auth)).status).toBe(200);
    expect((await request(app).post(`/api/v1/leave-requests/${employeeId}/approve`).set(cashier.auth).send({})).status).toBe(403);
  });

  it('keeps employees inside the company', async () => {
    const other = await createTestCompany('OTHER HR LTD');
    expect((await request(app).get(`/api/v1/employees/${employeeId}`).set(other.admin.auth)).status).toBe(404);
    expect((await request(app).get('/api/v1/employees').set(other.admin.auth)).body.total).toBe(0);
  });
});

describe('departments and employees', () => {
  it('creates, renames and refuses duplicates and deleting a used department', async () => {
    const created = await request(app).post('/api/v1/departments').set(admin()).send({ name: 'Finance' });
    expect(created.status).toBe(201);
    expect((await request(app).post('/api/v1/departments').set(admin()).send({ name: 'Finance' })).body.error.code).toBe('DEPARTMENT_NAME_TAKEN');
    await request(app).put(`/api/v1/employees/${employeeId}`).set(admin()).send({ branchId: setup.hq.id, fullName: 'Aline Uwase', hireDate: '2025-01-06', position: 'Accountant', departmentId: created.body.id }).expect(200);
    expect((await request(app).delete(`/api/v1/departments/${created.body.id}`).set(admin())).body.error.code).toBe('DEPARTMENT_IN_USE');
    expect((await request(app).get(`/api/v1/employees/${employeeId}`).set(admin())).body.nationalId).toBe(NATIONAL_ID); // not sent: kept
  });

  it('links one login to one employee and deactivates instead of deleting', async () => {
    const dup = await request(app).post('/api/v1/employees').set(admin()).send({ branchId: setup.hq.id, fullName: 'Second Person', hireDate: '2025-03-03', position: 'Clerk', userId: cashier.user.id });
    expect(dup.body.error.code).toBe('USER_ALREADY_LINKED');
    const off = await request(app).post(`/api/v1/employees/${employeeId}/deactivate`).set(admin());
    expect(off.body.active).toBe(false);
    await expect(prisma.employee.delete({ where: { id: employeeId } })).rejects.toThrow();
    expect((await request(app).post(`/api/v1/employees/${employeeId}/reactivate`).set(admin())).body.active).toBe(true);
  });
});

describe('contracts', () => {
  it('allows one contract at a time and checks end dates', async () => {
    const url = `/api/v1/employees/${employeeId}/contracts`;
    const first = await request(app).post(url).set(admin()).send({ type: 'PERMANENT', startDate: '2025-01-06', grossSalary: 450000 });
    expect(first.status).toBe(201);
    expect(first.body.active).toBe(true);
    expect((await request(app).post(url).set(admin()).send({ type: 'CASUAL', startDate: '2026-01-01', grossSalary: 100000 })).body.error.code).toBe('CONTRACT_OVERLAP');
    expect((await request(app).post(url).set(admin()).send({ type: 'FIXED_TERM', startDate: '2024-01-01', grossSalary: 1 })).body.error.code).toBe('END_DATE_REQUIRED');
    expect((await request(app).post(url).set(admin()).send({ type: 'CASUAL', startDate: '2024-05-01', endDate: '2024-04-01', grossSalary: 1 })).body.error.code).toBe('CONTRACT_DATES_INVALID');
    expect((await request(app).put(`${url}/${first.body.id}/end`).set(admin()).send({ endDate: '2025-01-01' })).body.error.code).toBe('CONTRACT_DATES_INVALID');
    await request(app).put(`${url}/${first.body.id}/end`).set(admin()).send({ endDate: '2025-12-31' }).expect(200);
    const next = await request(app).post(url).set(admin()).send({ type: 'FIXED_TERM', startDate: '2026-01-01', endDate: '2099-12-31', grossSalary: '500000.50' });
    expect(next.status).toBe(201);
    const profile = (await request(app).get(`/api/v1/employees/${employeeId}`).set(admin())).body;
    expect(profile.contracts).toHaveLength(2);
    expect(profile.activeContract.grossSalary).toBe('500000.50');
  });
});

describe('attendance', () => {
  it('checks in and out once a day, for oneself', async () => {
    expect((await request(app).post('/api/v1/attendance/check-out').set(cashier.auth).send({})).body.error.code).toBe('NOT_CHECKED_IN');
    const inRes = await request(app).post('/api/v1/attendance/check-in').set(cashier.auth).send({});
    expect(inRes.status).toBe(201);
    expect(inRes.body.employeeId).toBe(cashierEmployeeId);
    expect((await request(app).post('/api/v1/attendance/check-in').set(cashier.auth).send({})).body.error.code).toBe('ALREADY_CHECKED_IN');
    const out = await request(app).post('/api/v1/attendance/check-out').set(cashier.auth).send({});
    expect(out.body.workedMinutes).toBeGreaterThanOrEqual(0);
    expect((await request(app).post('/api/v1/attendance/check-out').set(cashier.auth).send({})).body.error.code).toBe('ALREADY_CHECKED_OUT');
    expect((await request(app).post('/api/v1/attendance/check-in').set(cashier.auth).send({ employeeId })).status).toBe(403);
    await request(app).post('/api/v1/attendance/check-in').set(admin()).send({ employeeId }).expect(201);
    expect((await request(app).get('/api/v1/attendance').set(viewer.auth)).body.data).toHaveLength(2);
  });
});

describe('leave', () => {
  const leave = (body: object, auth = cashier.auth) => request(app).post('/api/v1/leave-requests').set(auth).send(body);

  it('counts Monday to Friday', () => {
    expect(countLeaveDays('2027-03-01', '2027-03-07')).toBe(5);
    expect(countLeaveDays('2027-03-06', '2027-03-07')).toBe(0);
  });

  it('updates the balance on approval, rejects overlaps and over-entitlement', async () => {
    await request(app).put('/api/v1/leave-entitlements').set(admin()).send({ entitlements: [{ type: 'ANNUAL', days: 5 }, { type: 'SICK', days: null }] }).expect(200);
    const first = await leave({ type: 'ANNUAL', fromDate: `${year}-03-02`, toDate: `${year}-03-04`, reason: 'Family' });
    expect(first.status).toBe(201);
    expect(first.body.status).toBe('PENDING');
    expect(first.body.days).toBe('3.0');
    expect((await leave({ type: 'SICK', fromDate: `${year}-03-04`, toDate: `${year}-03-05` })).body.error.code).toBe('LEAVE_OVERLAP');
    expect((await leave({ type: 'ANNUAL', fromDate: `${year}-04-01`, toDate: `${year}-04-30` })).body.error.code).toBe('INSUFFICIENT_LEAVE');
    expect((await leave({ type: 'ANNUAL', fromDate: `${year}-03-06`, toDate: `${year}-03-07` })).body.error.code).toBe('LEAVE_NO_WORKING_DAYS');
    expect((await leave({ type: 'ANNUAL', fromDate: `${year}-12-30`, toDate: `${year + 1}-01-02` })).body.error.code).toBe('LEAVE_SPANS_YEARS');

    const approved = await request(app).post(`/api/v1/leave-requests/${first.body.id}/approve`).set(admin()).send({ note: 'Enjoy' });
    expect(approved.body.status).toBe('APPROVED');
    expect((await request(app).post(`/api/v1/leave-requests/${first.body.id}/reject`).set(admin()).send({})).body.error.code).toBe('LEAVE_ALREADY_DECIDED');
    const profile = (await request(app).get(`/api/v1/employees/${cashierEmployeeId}`).set(admin())).body;
    expect(profile.leaveBalances.find((b: { type: string }) => b.type === 'ANNUAL')).toMatchObject({ entitledDays: '5.0' });
    const balance = await prisma.leaveBalance.findUniqueOrThrow({ where: { employeeId_type_year: { employeeId: cashierEmployeeId, type: 'ANNUAL', year } } });
    expect(balance.takenDays.toString()).toBe('3');
    // Only 2 days remain this year.
    expect((await leave({ type: 'ANNUAL', fromDate: `${year}-05-04`, toDate: `${year}-05-08` })).body.error.code).toBe('INSUFFICIENT_LEAVE');
    const ok = await leave({ type: 'ANNUAL', fromDate: `${year}-05-04`, toDate: `${year}-05-05` });
    expect(ok.status).toBe(201);
    const rejected = await request(app).post(`/api/v1/leave-requests/${ok.body.id}/reject`).set(admin()).send({ note: 'Busy' });
    expect(rejected.body.status).toBe('REJECTED');
    const again = await prisma.leaveBalance.findUniqueOrThrow({ where: { employeeId_type_year: { employeeId: cashierEmployeeId, type: 'ANNUAL', year } } });
    expect(again.takenDays.toString()).toBe('3'); // rejection changes nothing
    // A rejected request frees its dates.
    expect((await leave({ type: 'ANNUAL', fromDate: `${year}-05-04`, toDate: `${year}-05-04` })).status).toBe(201);
  });

  it('shows self-service users their own requests only and links to my record', async () => {
    const mine = await request(app).get('/api/v1/leave-requests').set(cashier.auth);
    expect(mine.body.data.every((r: { employeeId: string }) => r.employeeId === cashierEmployeeId)).toBe(true);
    const me = await request(app).get('/api/v1/employees/me').set(cashier.auth);
    expect(me.body.employee.id).toBe(cashierEmployeeId);
    expect(me.body.today.checkIn).toBeTruthy();
    expect((await request(app).get('/api/v1/employees/me').set(setup.admin.auth)).body.employee).toBeNull();
  });
});
