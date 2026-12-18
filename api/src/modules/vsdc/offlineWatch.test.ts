import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeOfflineState } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { config } from '../../lib/config.js';
import { prisma } from '../../lib/prisma.js';
import { blockSales, installRraContactHook, recordRraContact, runOfflineWatch } from '../../lib/rraContact.js';
import { VsdcClient } from '../../lib/vsdc/client.js';
import { createCompanyWithDevice, startFakeVsdc, vsdcOk } from '../../test/fakeVsdc.js';
import { createSaleItem, seedSaleCodeLists, stockIn } from '../../test/salesFixtures.js';
import { SAVE_SALES_PATH } from '../sales/sales.service.js';

const app = createApp();
let vsdc: Awaited<ReturnType<typeof startFakeVsdc>>;
let setup: Awaited<ReturnType<typeof createCompanyWithDevice>>;
let item: Awaited<ReturnType<typeof createSaleItem>>;
let refuse = false;
let counter = 0;
const HOUR = 3_600_000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

beforeAll(async () => {
  await seedSaleCodeLists();
  vsdc = await startFakeVsdc();
  vsdc.reply(SAVE_SALES_PATH, () => {
    if (refuse) return { resultCd: '921', resultMsg: 'Sales data cannot be received', resultDt: '20261201000000', data: null };
    counter += 1;
    return vsdcOk({ rcptNo: counter, intrlData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY', rcptSign: 'TQZMKL57AGBMSTPO', totRcptNo: counter, vsdcRcptPbctDate: '20261210100000', sdcId: 'SDC010000005', mrcNo: 'WIS01006230' });
  });
  setup = await createCompanyWithDevice(vsdc.url, 'OFFLINE TEST LTD');
  item = await createSaleItem(setup.company.id, { name: 'Offline item', defaultPrice: '1180', taxTyCd: 'B' });
  await stockIn(setup, [{ itemId: item.id, qty: 100 }]);
});
beforeEach(async () => {
  refuse = false;
  await prisma.device.update({
    where: { id: setup.device.id },
    data: { lastHealthOkAt: new Date(), mrcNo: 'WIS01006230', sdcId: 'SDC010000005', lastRraContactAt: new Date(), offlineWarnedAt: null, salesBlockedReason: null, salesBlockedAt: null },
  });
});
afterAll(async () => {
  VsdcClient.onAnswer = null;
  await vsdc.close();
  await prisma.$disconnect();
});

const sell = () =>
  request(app).post('/api/v1/sales/invoices').set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: 1180 }] });
const health = async () => (await request(app).get('/api/v1/vsdc/health').set(setup.admin.auth).expect(200)).body;
const device = () => prisma.device.findUniqueOrThrow({ where: { id: setup.device.id } });

describe('24-hour offline watch (CMSR-33, T27)', () => {
  it('computes hours offline, the 20 h warning and the time left before the block', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const at = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * HOUR);
    expect(computeOfflineState({ lastContactAt: at(5), warnHours: 20, maxHours: 24, now })).toEqual({ hours: 5, warning: false, overLimit: false, hoursUntilBlock: null });
    expect(computeOfflineState({ lastContactAt: at(20), warnHours: 20, maxHours: 24, now })).toMatchObject({ warning: true, overLimit: false, hoursUntilBlock: 4 });
    expect(computeOfflineState({ lastContactAt: at(21.5), warnHours: 20, maxHours: 24, now })).toMatchObject({ hours: 21.5, hoursUntilBlock: 2.5 });
    expect(computeOfflineState({ lastContactAt: at(24), warnHours: 20, maxHours: 24, now })).toMatchObject({ warning: true, overLimit: true, hoursUntilBlock: null });
    expect(computeOfflineState({ lastContactAt: null, warnHours: 20, maxHours: 24, now })).toEqual({ hours: null, warning: false, overLimit: false, hoursUntilBlock: null });
  });

  it('warns at 20 h without spamming, shows it in the health status, and blocks sales at 24 h until RRA answers', async () => {
    const notify = vi.fn(async () => undefined);
    const run = (now: Date) => runOfflineWatch({ now: () => now, notify, deviceId: setup.device.id });
    expect((await health()).offlineWarning).toBe(false);

    // 19 h: nothing. 21 h: one warning, with the time left.
    await prisma.device.update({ where: { id: setup.device.id }, data: { lastRraContactAt: ago(19) } });
    expect(await run(new Date())).toEqual({ warned: 0, blocked: 0 });
    await prisma.device.update({ where: { id: setup.device.id }, data: { lastRraContactAt: ago(21) } });
    expect(await run(new Date())).toEqual({ warned: 1, blocked: 0 });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'warning', branchName: setup.hq.name, hours: 21 }));
    const warned = await health();
    expect(warned).toMatchObject({ offlineWarning: true, salesBlockedReason: null });
    expect(warned.hoursSinceRraContact).toBeCloseTo(21, 0);
    expect(warned.hoursUntilBlock).toBeCloseTo(3, 0);
    await sell().expect(201); // still allowed after the warning

    // The same period does not warn again within 2 hours, but does after 2 hours.
    expect(await run(new Date())).toEqual({ warned: 0, blocked: 0 });
    expect(await run(new Date(Date.now() + 2.1 * HOUR))).toEqual({ warned: 1, blocked: 0 });
    expect(notify).toHaveBeenCalledTimes(2);

    // 24 h: sales are blocked with a clear code, on every receipt route.
    await prisma.device.update({ where: { id: setup.device.id }, data: { lastRraContactAt: ago(24.5), offlineWarnedAt: null } });
    expect(await run(new Date())).toEqual({ warned: 0, blocked: 1 });
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'blocked' }));
    expect(await device()).toMatchObject({ salesBlockedReason: 'RRA_OFFLINE_24H' });
    const blocked = await sell().expect(423);
    expect(blocked.body.error.code).toBe('VSDC_OFFLINE_LIMIT');
    expect(await health()).toMatchObject({ salesBlockedReason: 'RRA_OFFLINE_24H', offlineWarning: true, hoursUntilBlock: null });
    for (const path of ['/api/v1/proformas', '/api/v1/training/sales/invoices']) {
      const res = await request(app).post(path).set(setup.admin.auth).set('Idempotency-Key', randomUUID()).send({ lines: [{ itemId: item.id, qty: 1 }], payments: [{ methodCd: '01', amount: 1180 }], validUntil: '2030-01-01' });
      expect([423, 403], path).toContain(res.status);
    }
    // Straight after the block message nothing more is sent; a reminder follows only after 2 hours.
    const calls = notify.mock.calls.length;
    expect(await run(new Date())).toEqual({ warned: 0, blocked: 0 });
    expect(notify.mock.calls.length).toBe(calls);
    expect(await run(new Date(Date.now() + 2.1 * HOUR))).toEqual({ warned: 1, blocked: 0 });
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'blocked' }));

    // RRA answers again: the block and the warning are lifted at once.
    expect(await recordRraContact(setup.device.id, prisma, new Date(), { force: true })).toBe(true);
    expect(await device()).toMatchObject({ salesBlockedReason: null, offlineWarnedAt: null });
    expect((await health()).offlineWarning).toBe(false);
    await sell().expect(201);
  });

  it('refuses a sale past 24 h even when the watch job has not run', async () => {
    await prisma.device.update({ where: { id: setup.device.id }, data: { lastRraContactAt: ago(64) } });
    expect((await device()).salesBlockedReason).toBeNull();
    expect((await sell().expect(423)).body.error.code).toBe('VSDC_OFFLINE_LIMIT');
    expect(await health()).toMatchObject({ salesBlockedReason: 'RRA_OFFLINE_24H', hoursUntilBlock: null });
  });

  it('blocks when the VSDC refuses to issue numbers (offline-limit result code) and unblocks on the next contact', async () => {
    refuse = true;
    const refused = await sell();
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(await device()).toMatchObject({ salesBlockedReason: 'RRA_OFFLINE_24H' });
    expect((await prisma.salesInvoice.findFirstOrThrow({ where: { deviceId: setup.device.id }, orderBy: { createdAt: 'desc' } })).status).toBe('FAILED');
    refuse = false;
    expect((await sell().expect(423)).body.error.code).toBe('VSDC_OFFLINE_LIMIT');
    // A normal answer from the VSDC (any 000/001 call) is RRA contact and lifts the block.
    installRraContactHook();
    const client = new VsdcClient({ baseUrl: vsdc.url, tin: setup.company.tin!, bhfId: setup.hq.bhfId, retries: 0 });
    vsdc.reply('/code/selectCodes', () => vsdcOk(null, '001'));
    await client.call('/code/selectCodes', { lastReqDt: '20200101000000' });
    await vi.waitFor(async () => expect((await device()).salesBlockedReason).toBeNull(), { timeout: 3000 });
    await sell().expect(201);
  });

  it('only counts success answers as contact, and a refusal code other than the offline limit does not block', async () => {
    installRraContactHook();
    const before = (await device()).lastRraContactAt!;
    await prisma.device.update({ where: { id: setup.device.id }, data: { lastRraContactAt: ago(10) } });
    const client = new VsdcClient({ baseUrl: vsdc.url, tin: setup.company.tin!, bhfId: setup.hq.bhfId, retries: 0 });
    vsdc.reply('/code/selectCodes', () => ({ resultCd: '901', resultMsg: 'not valid device', resultDt: '20261201000000', data: null }));
    await client.call('/code/selectCodes', { lastReqDt: '20200101000000' });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await device()).lastRraContactAt!.getTime()).toBeLessThan(before.getTime() - 5 * HOUR);
    expect(config.VSDC_OFFLINE_LIMIT_CODES).toContain('921');
    await blockSales(setup.device.id);
    expect((await device()).salesBlockedReason).toBe('RRA_OFFLINE_24H');
  });
});
