import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { closedPort, startFakePrinter } from '../../test/fakePrinter.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';

const app = createApp();
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let printer: Awaited<ReturnType<typeof startFakePrinter>>;
let unreachable: number;

const create = (body: Record<string, unknown>, auth = setup.admin.auth) =>
  request(app).post('/api/v1/printers').set(auth).set('x-branch-id', setup.hq.id).send(body);
const list = (auth = setup.admin.auth, query = '') =>
  request(app).get(`/api/v1/printers${query}`).set(auth).set('x-branch-id', setup.hq.id);

beforeAll(async () => {
  setup = await createTestCompany('PRINTERS LTD');
  printer = await startFakePrinter();
  unreachable = await closedPort();
});
afterAll(async () => {
  await printer.close();
  await prisma.$disconnect();
});

describe('printers (CMSR-61)', () => {
  it('creates a default branch printer and audits it', async () => {
    const response = await create({ name: 'Till 1', host: printer.host, port: printer.port, width: 80, isDefault: true }).expect(201);
    expect(response.body).toMatchObject({ branchId: setup.hq.id, name: 'Till 1', host: printer.host, port: printer.port, width: 80, isDefault: true, active: true });
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'Printer', entityId: response.body.id, action: 'CREATE' } });
    expect(audit).toMatchObject({ userId: setup.admin.user.id, after: expect.objectContaining({ name: 'Till 1', isDefault: true }) });
  });

  it('rejects a duplicate name and an invalid address', async () => {
    await create({ name: 'Till 1', host: printer.host }).expect(409).expect((res) => expect(res.body.error.code).toBe('PRINTER_NAME_TAKEN'));
    await create({ name: 'Bad', host: 'http://printer.local/jobs' }).expect(400);
    await create({ name: 'Bad port', host: '10.0.0.5', port: 70000 }).expect(400);
    await create({ name: 'Bad width', host: '10.0.0.5', width: 70 }).expect(400);
  });

  it('keeps one default per branch and lists it first', async () => {
    const second = await create({ name: 'Till 2', host: '10.0.0.9', isDefault: true }).expect(201);
    const rows = await list().expect(200);
    const till1 = rows.body.data.find((row: { name: string }) => row.name === 'Till 1');
    expect(till1.isDefault).toBe(false);
    expect(rows.body.data[0]).toMatchObject({ id: second.body.id, isDefault: true });
  });

  it('updates a printer and records before/after', async () => {
    const created = await create({ name: 'Back office', host: '10.0.0.20', width: 80 }).expect(201);
    const updated = await request(app)
      .put(`/api/v1/printers/${created.body.id}`)
      .set(setup.admin.auth)
      .set('x-branch-id', setup.hq.id)
      .send({ width: 58, port: 9101 })
      .expect(200);
    expect(updated.body).toMatchObject({ width: 58, port: 9101, isDefault: false });
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'Printer', entityId: created.body.id, action: 'UPDATE' }, orderBy: { at: 'desc' } });
    expect(audit).toMatchObject({ before: expect.objectContaining({ width: 80, port: 9100 }), after: expect.objectContaining({ width: 58, port: 9101 }) });
  });

  it('deactivates instead of deleting, and clears the default flag', async () => {
    const created = await create({ name: 'Spare', host: '10.0.0.30', isDefault: true }).expect(201);
    const response = await request(app)
      .patch(`/api/v1/printers/${created.body.id}/active`)
      .set(setup.admin.auth)
      .set('x-branch-id', setup.hq.id)
      .send({ active: false })
      .expect(200);
    expect(response.body).toMatchObject({ active: false, isDefault: false });
    const active = await list().expect(200);
    expect(active.body.data.some((row: { id: string }) => row.id === created.body.id)).toBe(false);
    const all = await list(setup.admin.auth, '?includeInactive=true').expect(200);
    expect(all.body.data.some((row: { id: string }) => row.id === created.body.id)).toBe(true);
  });

  it('is branch-scoped and tenant-isolated', async () => {
    const otherBranch = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '01', name: 'Second' } });
    await request(app)
      .get('/api/v1/printers')
      .set(setup.admin.auth)
      .set('x-branch-id', otherBranch.id)
      .expect(403)
      .expect((res) => expect(res.body.error.code).toBe('BRANCH_FORBIDDEN'));

    const other = await createTestCompany('OTHER PRINTERS LTD');
    const otherList = await request(app).get('/api/v1/printers').set(other.admin.auth).set('x-branch-id', other.hq.id).expect(200);
    expect(otherList.body.data).toEqual([]);
    // The other company's admin cannot touch this company's printers.
    const targets = await list().expect(200);
    await request(app)
      .put(`/api/v1/printers/${targets.body.data[0].id}`)
      .set(other.admin.auth)
      .set('x-branch-id', other.hq.id)
      .send({ name: 'Stolen' })
      .expect(404);
  });

  it('denies settings to a cashier and writes to the Auditor', async () => {
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await list(cashier.auth).set('x-branch-id', setup.hq.id).expect(403);
    const auditor = await createTestUser({ roleId: setup.roles.Auditor, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await list(auditor.auth).set('x-branch-id', setup.hq.id).expect(200);
    await create({ name: 'Auditor printer', host: '10.0.0.40' }, auditor.auth).expect(403).expect((res) => expect(res.body.error.code).toBe('READ_ONLY_ROLE'));
  });

  it('prints a test slip on the printer and reports an unreachable one', async () => {
    printer.reset();
    const live = await create({ name: 'Live', host: printer.host, port: printer.port }).expect(201);
    const sent = await request(app)
      .post(`/api/v1/printers/${live.body.id}/test`)
      .set(setup.admin.auth)
      .set('x-branch-id', setup.hq.id)
      .expect(200);
    expect(sent.body.sent).toBe(true);
    await printer.waitForJob();
    expect(printer.bytes().toString('latin1')).toContain('PRINTER TEST');
    expect([...printer.bytes().slice(0, 2)]).toEqual([0x1b, 0x40]);

    const dead = await create({ name: 'Dead', host: '127.0.0.1', port: unreachable }).expect(201);
    await request(app)
      .post(`/api/v1/printers/${dead.body.id}/test`)
      .set(setup.admin.auth)
      .set('x-branch-id', setup.hq.id)
      .expect(502)
      .expect((res) => expect(res.body.error.code).toBe('PRINTER_UNREACHABLE'));
  });
});
