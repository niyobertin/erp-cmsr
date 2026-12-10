import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VSDC_HEALTH } from '@cmsr/shared';
import { createApp } from '../app.js';
import { prisma } from '../lib/prisma.js';
import { getRedis } from '../lib/redis.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../modules/sales/sales.service.js';
import { checkDevice, listHealthDevices, type HealthDeps } from './health.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
const published: { channel: string; message: string }[] = [];
let receipt = 0;

const SELECT_CODES = '/code/selectCodes';

function deps(): HealthDeps {
  const redis = getRedis();
  return {
    db: prisma,
    redis: {
      hgetall: (key) => redis.hgetall(key),
      hset: (key, values) => redis.hset(key, values),
      publish: async (channel, message) => {
        published.push({ channel, message });
        return redis.publish(channel, message);
      },
    },
    timeoutMs: 500,
    retryMs: 1,
    sleep: async () => undefined,
  };
}

async function device() {
  const devices = await listHealthDevices(prisma);
  return devices.find((row) => row.id === setup.device.id)!;
}

function sell(itemId: string) {
  return request(app)
    .post('/api/v1/sales/invoices')
    .set(setup.admin.auth)
    .set('Idempotency-Key', randomUUID())
    .send({ lines: [{ itemId, qty: '1' }], payments: [{ methodCd: '01', amount: '1000' }] });
}

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, () => {
    receipt += 1;
    return vsdcOk({ rcptNo: receipt, intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: receipt, vsdcRcptPbctDate: '20261210110000', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
  });
  setup = await createCompanyWithDevice(vsdc.url, 'HEALTH TEST LTD');
  await prisma.device.update({ where: { id: setup.device.id }, data: { mrcNo: 'WIS01006230', sdcId: 'SDC010000005', lastHealthOkAt: null } });
  await getRedis().del(VSDC_HEALTH.redisKey(setup.device.id));
});

afterAll(async () => {
  await getRedis().del(VSDC_HEALTH.redisKey(setup.device.id));
  await vsdc.close();
  await prisma.$disconnect();
});

describe('VSDC health worker (CMSR-30, T11)', () => {
  it('pings selectCodes with lastReqDt = now; 001 counts as healthy and stamps lastHealthOkAt', async () => {
    vsdc.reply(SELECT_CODES, () => vsdcOk(null, '001'));
    expect(await checkDevice(await device(), deps())).toBe('OK');
    const body = vsdc.bodies(SELECT_CODES).at(-1)!;
    expect(body).toMatchObject({ tin: setup.company.tin, bhfId: '00' });
    expect(body.lastReqDt).toMatch(/^\d{14}$/);
    const row = await prisma.device.findUniqueOrThrow({ where: { id: setup.device.id } });
    expect(row.lastHealthOkAt).not.toBeNull();
    expect(published.at(-1)).toMatchObject({ channel: VSDC_HEALTH.channel });
    expect(JSON.parse(published.at(-1)!.message)).toMatchObject({ deviceId: setup.device.id, branchId: setup.hq.id, status: 'OK', failures: 0 });
  });

  it('a stopped VSDC is BLOCKED within one run, receipts get 423, and it recovers on its own', async () => {
    const item = await createSaleItem(setup.company.id, { defaultPrice: '1000' });
    await stockIn(setup, [{ itemId: item.id, qty: 3 }]);
    await sell(item.id).expect(201);

    vsdc.down(SELECT_CODES);
    const calls = vsdc.bodies(SELECT_CODES).length;
    expect(await checkDevice(await device(), deps())).toBe('BLOCKED');
    expect(vsdc.bodies(SELECT_CODES).length - calls).toBe(VSDC_HEALTH.blockAfterFailures);
    expect(JSON.parse(published.at(-1)!.message)).toMatchObject({ status: 'BLOCKED', failures: 3 });

    const blocked = await sell(item.id).expect(423);
    expect(blocked.body.error.code).toBe('VSDC_BLOCKED');
    const health = await request(app).get('/api/v1/vsdc/health').set(setup.admin.auth).expect(200);
    expect(health.body).toMatchObject({ status: 'BLOCKED', failures: 3 });

    // Still down: one check per run, nothing new published.
    const before = published.length;
    const callsBlocked = vsdc.bodies(SELECT_CODES).length;
    expect(await checkDevice(await device(), deps())).toBe('BLOCKED');
    expect(vsdc.bodies(SELECT_CODES).length - callsBlocked).toBe(1);
    expect(published.length).toBe(before);

    // Back up: OK on the next run, receipts allowed again.
    vsdc.reply(SELECT_CODES, () => vsdcOk(null, '001'));
    expect(await checkDevice(await device(), deps())).toBe('OK');
    expect(JSON.parse(published.at(-1)!.message)).toMatchObject({ status: 'OK', failures: 0 });
    await sell(item.id).expect(201);
  });

  it('an error result code is a failure that is retried in the same run; a success resets it', async () => {
    let attempt = 0;
    vsdc.reply(SELECT_CODES, () => {
      attempt += 1;
      return attempt === 1 ? vsdcOk(null, '999') : vsdcOk(null, '001');
    });
    expect(await checkDevice(await device(), deps())).toBe('OK');
    expect(attempt).toBe(2);
    expect(await getRedis().hget(VSDC_HEALTH.redisKey(setup.device.id), 'failures')).toBe('0');
  });
});
