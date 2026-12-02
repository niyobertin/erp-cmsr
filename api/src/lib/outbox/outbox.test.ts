import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OUTBOX, outboxBackoffMs, type OutboxDeadEvent } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { createCompanyWithDevice, startFakeVsdc } from '../../test/fakeVsdc.js';
import { createTestUser } from '../../test/helpers.js';
import { prisma } from '../prisma.js';
import { VsdcUnavailableError } from '../vsdc/client.js';
import {
  createAdvisoryLock,
  createDeviceSender,
  createPrismaOutboxStore,
  devicesWithDueRows,
  processDeviceOutbox,
  registerOnSent,
  unregisterOnSent,
  type OutboxDeps,
  type OutboxJobRow,
  type SendResult,
} from './outbox.processor.js';
import { enqueue } from './outbox.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;

beforeAll(async () => {
  vsdc = await startFakeVsdc();
});
afterAll(async () => {
  await vsdc.close();
  await prisma.$disconnect();
});
afterEach(() => {
  vi.useRealTimers();
});

const ok: SendResult = { resultCd: '000', resultMsg: 'It is succeeded' };

/** Prisma store + real advisory lock; the VSDC, the clock and notifications are the test's. */
function deps(send: (row: OutboxJobRow) => Promise<SendResult>, extra: Partial<OutboxDeps> = {}) {
  const dead: OutboxDeadEvent[] = [];
  const value: OutboxDeps = {
    store: createPrismaOutboxStore(prisma),
    send,
    now: () => new Date(),
    maxAttempts: OUTBOX.defaultMaxAttempts,
    notifyDead: async (event) => {
      dead.push(event);
    },
    withDeviceLock: createAdvisoryLock(prisma),
    ...extra,
  };
  return { deps: value, dead };
}

async function queue(deviceId: string, rows: { endpoint?: string; dependsOn?: bigint; sourceType?: string; sourceId?: string }[]) {
  return prisma.$transaction(async (tx) => {
    const ids: bigint[] = [];
    for (const [index, row] of rows.entries()) {
      ids.push(
        await enqueue(tx, {
          deviceId,
          endpoint: row.endpoint ?? '/items/saveItems',
          payload: { itemCd: `RW2NTU000000${index}` },
          dependsOn: row.dependsOn ?? null,
          sourceType: row.sourceType ?? 'TestItem',
          sourceId: row.sourceId ?? `item-${index}`,
        }),
      );
    }
    return ids;
  });
}

const statuses = async (ids: bigint[]) =>
  (await prisma.outbox.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } })).map((row) => row.status);

describe('OutboxService.enqueue', () => {
  it("writes in the caller's transaction: a rollback leaves no outbox row", async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX TX LTD');
    await expect(
      prisma.$transaction(async (tx) => {
        await enqueue(tx, { deviceId: device.id, endpoint: '/items/saveItems', payload: { a: 1 }, sourceType: 'TestItem', sourceId: 'x' });
        throw new Error('business rule failed');
      }),
    ).rejects.toThrow('business rule failed');
    expect(await prisma.outbox.count({ where: { deviceId: device.id } })).toBe(0);

    const [id] = await queue(device.id, [{}]);
    expect(await prisma.outbox.findUniqueOrThrow({ where: { id: id! } })).toMatchObject({ status: 'PENDING', attempts: 0, deviceId: device.id });
  });

  it('rejects an unknown device or dependsOn', async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX BAD LTD');
    await expect(queue('00000000-0000-0000-0000-000000000001', [{}])).rejects.toMatchObject({ code: 'DEVICE_NOT_FOUND' });
    await expect(queue(device.id, [{ dependsOn: 999_999_999n }])).rejects.toThrow('does not exist');
  });
});

describe('outbox processor (CMSR-31)', () => {
  it('sends rows of a device strictly by id, with the exact VSDC request JSON', async () => {
    const { device, company } = await createCompanyWithDevice(vsdc.url, 'OUTBOX ORDER LTD');
    const ids = await queue(device.id, [{}, { endpoint: '/stock/saveStockItems' }, {}]);
    vsdc.requests.length = 0;
    vsdc.reply('/items/saveItems', () => ({ resultCd: '000', resultMsg: 'It is succeeded', resultDt: '', data: null }));
    vsdc.reply('/stock/saveStockItems', () => ({ resultCd: '000', resultMsg: 'It is succeeded', resultDt: '', data: null }));

    const { deps: d } = deps(createDeviceSender(prisma, 5_000));
    const result = await processDeviceOutbox(device.id, d);

    expect(result).toMatchObject({ sent: 3, failed: 0, dead: 0 });
    expect(vsdc.requests.map((r) => [r.path, r.body])).toEqual([
      ['/items/saveItems', { tin: company.tin, bhfId: '00', itemCd: 'RW2NTU0000000' }],
      ['/stock/saveStockItems', { tin: company.tin, bhfId: '00', itemCd: 'RW2NTU0000001' }],
      ['/items/saveItems', { tin: company.tin, bhfId: '00', itemCd: 'RW2NTU0000002' }],
    ]);
    expect(await statuses(ids)).toEqual(['SENT', 'SENT', 'SENT']);
    expect(await prisma.outbox.findUniqueOrThrow({ where: { id: ids[0]! } })).toMatchObject({ attempts: 1, lastResultCd: '000', sentAt: expect.any(Date) });
  });

  it('stops at a failed row so later rows never overtake it', async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX STOP LTD');
    const ids = await queue(device.id, [{}, {}, {}]);
    const sent: bigint[] = [];
    const { deps: d } = deps(async (row) => {
      if (row.id === ids[1]) throw new VsdcUnavailableError(1, new Error('timeout'));
      sent.push(row.id);
      return ok;
    });
    const result = await processDeviceOutbox(device.id, d);
    expect(result).toMatchObject({ sent: 1, failed: 1, stoppedAt: { id: ids[1]!.toString(), reason: 'FAILED' } });
    expect(sent).toEqual([ids[0]]);
    expect(await statuses(ids)).toEqual(['SENT', 'FAILED', 'PENDING']);
    const failed = await prisma.outbox.findUniqueOrThrow({ where: { id: ids[1]! } });
    expect(failed.lastError).toContain('VSDC unavailable');
  });

  it('waits for dependsOn to be SENT (a DEAD parent holds its children, other rows continue)', async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX DEP LTD');
    const [movement] = await queue(device.id, [{ endpoint: '/stock/saveStockItems' }]);
    const [master] = await queue(device.id, [{ endpoint: '/stockMaster/saveStockMaster', dependsOn: movement! }]);
    const { deps: d, dead } = deps(async (row) => (row.endpoint === '/stock/saveStockItems' ? { resultCd: '910', resultMsg: 'Request parameter error' } : ok));

    const first = await processDeviceOutbox(device.id, d);
    expect(first).toMatchObject({ sent: 0, dead: 1, stoppedAt: { id: master!.toString(), reason: 'DEPENDENCY' } });
    expect(await statuses([movement!, master!])).toEqual(['DEAD', 'PENDING']);
    expect(dead).toEqual([expect.objectContaining({ id: movement!.toString(), endpoint: '/stock/saveStockItems', attempts: 1 })]);

    // A manager fixes the cause and retries the parent: the child follows it.
    await prisma.outbox.update({ where: { id: movement! }, data: { status: 'PENDING', attempts: 0 } });
    const { deps: healthy } = deps(async () => ok);
    expect(await processDeviceOutbox(device.id, healthy)).toMatchObject({ sent: 2 });
    expect(await statuses([movement!, master!])).toEqual(['SENT', 'SENT']);
  });

  it('backs off 10 s, 30 s, 2 min, 10 min, 30 min, then hourly', async () => {
    expect([1, 2, 3, 4, 5, 6, 7, 19].map(outboxBackoffMs)).toEqual([10_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000, 3_600_000, 3_600_000]);

    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX BACKOFF LTD');
    const [id] = await queue(device.id, [{}]);
    let now = new Date('2026-12-01T08:00:00Z');
    const { deps: d } = deps(async () => ({ resultCd: '999', resultMsg: 'unknown' }), { now: () => now });
    const delays: number[] = [];
    for (let attempt = 1; attempt <= 7; attempt++) {
      await processDeviceOutbox(device.id, d);
      const row = await prisma.outbox.findUniqueOrThrow({ where: { id: id! } });
      expect(row).toMatchObject({ status: 'FAILED', attempts: attempt, lastResultCd: '999' });
      delays.push(row.nextTryAt!.getTime() - now.getTime());
      // Not due yet: a run before nextTryAt sends nothing.
      expect(await processDeviceOutbox(device.id, d)).toMatchObject({ sent: 0, failed: 0, stoppedAt: { reason: 'NOT_DUE' } });
      now = row.nextTryAt!;
    }
    expect(delays).toEqual([10_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000, 3_600_000]);
  });

  it('rides out a 1-hour VSDC outage (fake timers) and then sends everything in order', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX OUTAGE LTD');
    const ids = await queue(device.id, [{}, {}, {}]);
    let vsdcUp = false;
    const sent: bigint[] = [];
    const { deps: d, dead } = deps(async (row) => {
      if (!vsdcUp) throw new VsdcUnavailableError(1, new Error('connect ECONNREFUSED'));
      sent.push(row.id);
      return ok;
    });

    // The worker ticks every 10 s for one hour while the VSDC is down.
    for (let tick = 0; tick <= 360; tick++) {
      await processDeviceOutbox(device.id, d);
      vi.advanceTimersByTime(10_000);
    }
    const head = await prisma.outbox.findUniqueOrThrow({ where: { id: ids[0]! } });
    // Tries at 0 s, 10 s, 40 s, 2 min 40 s, 12 min 40 s and 42 min 40 s; the next is an hour later.
    expect(head).toMatchObject({ status: 'FAILED', attempts: 6 });
    expect(head.nextTryAt!.toISOString()).toBe('2026-12-01T10:42:40.000Z');
    expect(await statuses(ids)).toEqual(['FAILED', 'PENDING', 'PENDING']);
    expect(dead).toEqual([]);

    vsdcUp = true;
    vi.setSystemTime(head.nextTryAt!);
    expect(await processDeviceOutbox(device.id, d)).toMatchObject({ sent: 3 });
    expect(sent).toEqual(ids);
  });

  it('marks a row DEAD after the maximum attempts and notifies managers', async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX DEAD LTD');
    const ids = await queue(device.id, [{}, {}]);
    let now = new Date('2026-12-01T08:00:00Z');
    const { deps: d, dead } = deps(async (row) => (row.id === ids[0] ? { resultCd: '894', resultMsg: 'communication' } : ok), { now: () => now, maxAttempts: 3 });
    for (let run = 0; run < 3; run++) {
      await processDeviceOutbox(device.id, d);
      now = new Date(now.getTime() + 2 * 3_600_000);
    }
    expect(await statuses(ids)).toEqual(['DEAD', 'SENT']);
    expect(await prisma.outbox.findUniqueOrThrow({ where: { id: ids[0]! } })).toMatchObject({ attempts: 3, nextTryAt: null, lastResultCd: '894' });
    expect(dead).toHaveLength(1);
    expect(dead[0]).toMatchObject({ id: ids[0]!.toString(), deviceId: device.id, attempts: 3 });
  });

  it('runs the onSent handler in the same transaction as SENT', async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX ONSENT LTD');
    const ids = await queue(device.id, [{ sourceType: 'OnSentProbe', sourceId: 'a' }, { sourceType: 'OnSentProbe', sourceId: 'b' }]);
    const marked: string[] = [];
    registerOnSent('OnSentProbe', async (_tx, row) => {
      if (row.sourceId === 'b') throw new Error('source update failed');
      marked.push(row.sourceId);
    });
    try {
      const { deps: d } = deps(async () => ok);
      await expect(processDeviceOutbox(device.id, d)).rejects.toThrow('source update failed');
      expect(marked).toEqual(['a']);
      // The failed handler rolled back its row's SENT: it is sent again next run.
      expect(await statuses(ids)).toEqual(['SENT', 'PENDING']);
    } finally {
      unregisterOnSent('OnSentProbe');
    }
  });

  it('holds a Postgres advisory lock per device', async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX LOCK LTD');
    await queue(device.id, [{}]);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => (entered = resolve));
    const { deps: slow } = deps(async () => {
      entered();
      await gate;
      return ok;
    });
    const first = processDeviceOutbox(device.id, slow);
    await inside;
    const { deps: second } = deps(async () => ok);
    expect(await processDeviceOutbox(device.id, second)).toEqual({ sent: 0, failed: 0, dead: 0, locked: true });
    release();
    expect(await first).toMatchObject({ sent: 1 });
  });

  it('lists devices with a row due now', async () => {
    const { device } = await createCompanyWithDevice(vsdc.url, 'OUTBOX DUE LTD');
    await queue(device.id, [{}]);
    expect(await devicesWithDueRows(prisma)).toContain(device.id);
    await prisma.outbox.updateMany({ where: { deviceId: device.id }, data: { status: 'FAILED', nextTryAt: new Date(Date.now() + 60_000) } });
    expect(await devicesWithDueRows(prisma)).not.toContain(device.id);
  });
});

describe('/api/v1/vsdc/outbox', () => {
  it('lists the company queue by status with counts; other companies see nothing', async () => {
    const setup = await createCompanyWithDevice(vsdc.url, 'OUTBOX API LTD');
    const ids = await queue(setup.device.id, [{ sourceType: 'Item' }, { sourceType: 'Item' }, { sourceType: 'StockMovement' }]);
    await prisma.outbox.update({ where: { id: ids[0]! }, data: { status: 'DEAD', attempts: 20, lastError: 'gave up' } });

    const all = await request(app).get('/api/v1/vsdc/outbox').set(setup.admin.auth).expect(200);
    expect(all.body).toMatchObject({ total: 3, page: 1, pageSize: 25, counts: { PENDING: 2, FAILED: 0, DEAD: 1, SENT: 0 } });
    const deadOnly = await request(app).get('/api/v1/vsdc/outbox?status=DEAD').set(setup.admin.auth).expect(200);
    expect(deadOnly.body.data).toEqual([expect.objectContaining({ id: ids[0]!.toString(), status: 'DEAD', lastError: 'gave up' })]);
    const items = await request(app).get('/api/v1/vsdc/outbox?status=PENDING&sourceType=Item').set(setup.admin.auth).expect(200);
    expect(items.body.data.map((row: { id: string }) => row.id)).toEqual([ids[1]!.toString()]);

    const other = await createCompanyWithDevice(vsdc.url, 'OTHER CO LTD');
    const theirs = await request(app).get('/api/v1/vsdc/outbox').set(other.admin.auth).expect(200);
    expect(theirs.body.total).toBe(0);
    await request(app).post(`/api/v1/vsdc/outbox/${ids[0]}/retry`).set(other.admin.auth).expect(404);
  });

  it('retries a DEAD row (audited) and refuses SENT or PENDING rows', async () => {
    const setup = await createCompanyWithDevice(vsdc.url, 'OUTBOX RETRY LTD');
    const ids = await queue(setup.device.id, [{}, {}, {}]);
    await prisma.outbox.update({ where: { id: ids[0]! }, data: { status: 'DEAD', attempts: 20, lastResultCd: '910' } });
    await prisma.outbox.update({ where: { id: ids[1]! }, data: { status: 'SENT' } });

    const retried = await request(app).post(`/api/v1/vsdc/outbox/${ids[0]}/retry`).set(setup.admin.auth).expect(200);
    expect(retried.body).toMatchObject({ status: 'PENDING', attempts: 0, nextTryAt: null });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: 'Outbox', entityId: ids[0]!.toString() } });
    expect(log).toMatchObject({ action: 'UPDATE', userId: setup.admin.user.id, before: { status: 'DEAD', attempts: 20 } });

    expect((await request(app).post(`/api/v1/vsdc/outbox/${ids[1]}/retry`).set(setup.admin.auth).expect(409)).body.error.code).toBe('OUTBOX_ALREADY_SENT');
    expect((await request(app).post(`/api/v1/vsdc/outbox/${ids[2]}/retry`).set(setup.admin.auth).expect(409)).body.error.code).toBe('OUTBOX_ALREADY_PENDING');
    await request(app).post('/api/v1/vsdc/outbox/abc/retry').set(setup.admin.auth).expect(400);
  });

  it('lets reports.all read but only settings.manage retry; cashiers see nothing', async () => {
    const setup = await createCompanyWithDevice(vsdc.url, 'OUTBOX ROLES LTD');
    const [id] = await queue(setup.device.id, [{}]);
    await prisma.outbox.update({ where: { id: id! }, data: { status: 'DEAD' } });
    const accountant = await createTestUser({ role: 'Accountant', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/vsdc/outbox').set(accountant.auth).expect(200);
    await request(app).post(`/api/v1/vsdc/outbox/${id}/retry`).set(accountant.auth).expect(403);
    const cashier = await createTestUser({ role: 'Cashier', companyId: setup.company.id, branchIds: [setup.hq.id] });
    await request(app).get('/api/v1/vsdc/outbox').set(cashier.auth).expect(403);
  });
});
