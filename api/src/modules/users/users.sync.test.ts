import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createPrismaOutboxDeps, processDeviceOutbox, registerOnSent, unregisterOnSent } from '../../lib/outbox/outbox.processor.js';
import { prisma } from '../../lib/prisma.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { SAVE_BRANCH_USERS_PATH, USER_SOURCE_TYPE, markUserSyncedToRra } from './users.sync.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let branch2: { id: string };
let device2: { id: string };

const uniqueName = (base: string) => `${base}${randomUUID().slice(0, 8)}`;
const outboxDeps = () => createPrismaOutboxDeps(prisma, { timeoutMs: 2_000, notifyDead: async () => {} });
const rowsOf = (userId: string) => prisma.outbox.findMany({ where: { sourceType: USER_SOURCE_TYPE, sourceId: userId }, orderBy: { id: 'asc' } });

beforeAll(async () => {
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_BRANCH_USERS_PATH, () => vsdcOk(null));
  setup = await createCompanyWithDevice(vsdc.url, 'USER SYNC LTD');
  branch2 = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '01', name: 'USER SYNC LTD Remera' } });
  device2 = await prisma.device.create({
    data: { branchId: branch2.id, deviceSerial: `dvc-${randomUUID().slice(0, 8)}`, vsdcBaseUrl: vsdc.url, initializedAt: new Date(), dvcId: 'DVC2' },
  });
  await prisma.user.update({ where: { id: setup.admin.user.id }, data: { fullName: 'Admin User' } });
  registerOnSent(USER_SOURCE_TYPE, markUserSyncedToRra);
});
afterAll(async () => {
  unregisterOnSent(USER_SOURCE_TYPE);
  await vsdc.close();
  await prisma.$disconnect();
});

async function createUser(overrides: Record<string, unknown> = {}) {
  const response = await request(app)
    .post('/api/v1/users')
    .set(setup.admin.auth)
    .send({
      username: uniqueName('cashier'),
      fullName: 'Jane Doe',
      phone: '0788000000',
      password: 'Secret123',
      roleId: setup.roles.Cashier,
      branchIds: [setup.hq.id],
      ...overrides,
    })
    .expect(201);
  return response.body as { id: string; username: string; rraSync: string; syncedToRraAt: string | null };
}

describe('users backup to RRA (saveBrancheUsers via the outbox)', () => {
  it('queues the spec payload in the same transaction as the create; pwd is the stored argon2 hash', async () => {
    const created = await createUser();
    expect(created.rraSync).toBe('PENDING');

    const [row, ...rest] = await rowsOf(created.id);
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({ endpoint: '/branches/saveBrancheUsers', deviceId: setup.device.id, branchId: setup.hq.id, status: 'PENDING' });
    const { passwordHash, username } = await prisma.user.findUniqueOrThrow({ where: { id: created.id } });
    expect(row!.payload).toStrictEqual({
      userId: username,
      userNm: 'Jane Doe',
      pwd: passwordHash,
      adrs: null,
      cntc: '0788000000',
      authCd: 'Cashier',
      remark: null,
      useYn: 'Y',
      regrNm: 'Admin User',
      regrId: setup.admin.user.username,
      modrNm: 'Admin User',
      modrId: setup.admin.user.username,
    });
    expect(passwordHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(row!.payload)).not.toContain('Secret123');
  });

  it('reaches RRA with resultCd 000: the worker adds tin/bhfId and onSent marks the user synced', async () => {
    const created = await createUser();
    vsdc.requests.length = 0;
    const run = await processDeviceOutbox(setup.device.id, outboxDeps());
    expect(run.sent).toBeGreaterThanOrEqual(1);

    const sent = vsdc.bodies(SAVE_BRANCH_USERS_PATH).find((body) => body.userId === created.username);
    expect(sent).toMatchObject({ tin: setup.company.tin, bhfId: '00', userId: created.username, useYn: 'Y' });
    expect((await rowsOf(created.id))[0]!.status).toBe('SENT');

    const detail = await request(app).get(`/api/v1/users/${created.id}`).set(setup.admin.auth).expect(200);
    expect(detail.body.rraSync).toBe('SYNCED');
    expect(detail.body.syncedToRraAt).not.toBeNull();
  });

  it('a deactivated user is sent with useYn N; a removed branch receives useYn N too', async () => {
    const created = await createUser({ branchIds: [setup.hq.id, branch2.id] });
    expect((await rowsOf(created.id)).map((row) => row.deviceId).sort()).toEqual([setup.device.id, device2.id].sort());

    // Moved to Remera only: HQ must stop accepting this account.
    await request(app)
      .put(`/api/v1/users/${created.id}`)
      .set(setup.admin.auth)
      .send({ fullName: 'Jane Doe', phone: '0788000000', roleId: setup.roles.Cashier, branchIds: [branch2.id], active: true })
      .expect(200);
    const moved = (await rowsOf(created.id)).slice(2);
    expect(moved.map((row) => [row.deviceId, (row.payload as { useYn: string }).useYn])).toEqual([
      [device2.id, 'Y'],
      [setup.device.id, 'N'],
    ]);

    const deactivated = await request(app)
      .put(`/api/v1/users/${created.id}`)
      .set(setup.admin.auth)
      .send({ fullName: 'Jane Doe', roleId: setup.roles.Cashier, branchIds: [branch2.id], active: false })
      .expect(200);
    expect(deactivated.body).toMatchObject({ active: false, rraSync: 'PENDING', syncedToRraAt: null });
    const last = (await rowsOf(created.id)).at(-1)!;
    expect(last.deviceId).toBe(device2.id);
    expect(last.payload).toMatchObject({ userId: created.username, useYn: 'N', cntc: null });

    // The user is never deleted.
    expect(await prisma.user.count({ where: { id: created.id } })).toBe(1);
  });

  it('a password reset queues the new hash; a branch without an initialized device queues nothing', async () => {
    const created = await createUser();
    await request(app).post(`/api/v1/users/${created.id}/reset-password`).set(setup.admin.auth).expect(200);
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: created.id } });
    expect((await rowsOf(created.id)).at(-1)!.payload).toMatchObject({ pwd: passwordHash });

    const bare = await prisma.branch.create({ data: { companyId: setup.company.id, bhfId: '02', name: 'No device yet' } });
    const lonely = await createUser({ branchIds: [bare.id] });
    expect(lonely.rraSync).toBe('NOT_SYNCED');
    expect(await rowsOf(lonely.id)).toHaveLength(0);
  });

  it('rolls the outbox row back with the user when the create fails', async () => {
    const username = uniqueName('dup');
    await createUser({ username });
    const before = await prisma.outbox.count({ where: { companyId: setup.company.id } });
    await request(app)
      .post('/api/v1/users')
      .set(setup.admin.auth)
      .send({ username, fullName: 'Dup', password: 'Secret123', roleId: setup.roles.Cashier, branchIds: [setup.hq.id] })
      .expect(409);
    expect(await prisma.outbox.count({ where: { companyId: setup.company.id } })).toBe(before);
  });

  it('shows FAILED while a DEAD message has no later accepted one on that device', async () => {
    const created = await createUser();
    await prisma.outbox.updateMany({ where: { sourceType: USER_SOURCE_TYPE, sourceId: created.id }, data: { status: 'DEAD' } });
    const detail = await request(app).get(`/api/v1/users/${created.id}`).set(setup.admin.auth).expect(200);
    expect(detail.body.rraSync).toBe('FAILED');
  });
});
