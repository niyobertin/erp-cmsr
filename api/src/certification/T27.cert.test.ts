import { expect, vi } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { recordRraContact, runOfflineWatch } from '../lib/rraContact.js';
import { cert } from './support.js';

const HOUR = 3_600_000;

cert('T27', '24-hour offline rule: warning at 20 h, block at 24 h, recovery', '#16, #22', async ({ stack, attach, note }) => {
  const item = await stack.item('T27 juice', '1000');
  await stack.stock(item.id, 20);
  const notify = vi.fn(async () => undefined);
  const watch = () => runOfflineWatch({ deviceId: stack.deviceId, notify });
  const age = (hours: number) => prisma.device.update({ where: { id: stack.deviceId }, data: { lastRraContactAt: new Date(Date.now() - hours * HOUR), offlineWarnedAt: null } });
  const health = async () => (await stack.call('get', '/api/v1/vsdc/health')).body;

  await age(19);
  expect(await watch()).toEqual({ warned: 0, blocked: 0 });
  await age(21);
  expect(await watch()).toEqual({ warned: 1, blocked: 0 });
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'warning' }));
  const warned = await health();
  expect(warned).toMatchObject({ offlineWarning: true, salesBlockedReason: null });
  expect(warned.hoursUntilBlock).toBeGreaterThan(2);
  attach('health-warning.json', warned);
  expect((await stack.sale(item.id, 1, 1000)).status).toBe(201); // still allowed after the warning
  note('At 21 h without RRA contact: one warning to the admins and the status shows the time left; sales still work.');

  await age(24.5);
  expect(await watch()).toEqual({ warned: 0, blocked: 1 });
  const blocked = await stack.sale(item.id, 1, 1000);
  expect(blocked.status).toBe(423);
  expect(blocked.body.error.code).toBe('VSDC_OFFLINE_LIMIT');
  expect(await health()).toMatchObject({ salesBlockedReason: 'RRA_OFFLINE_24H' });
  attach('health-blocked.json', await health());
  attach('response.json', blocked.body.error);
  note('At 24 h every receipt route answers 423 VSDC_OFFLINE_LIMIT.');

  // RRA answers again (any 000/001 answer): the block lifts at once.
  expect(await recordRraContact(stack.deviceId, prisma, new Date(), { force: true })).toBe(true);
  expect((await health()).salesBlockedReason).toBeNull();
  expect((await stack.sale(item.id, 1, 1000)).status).toBe(201);

  // The VSDC itself refusing (offline-limit result code) blocks at once, whatever the clock says.
  await stack.sim().post('/__sim/scenarios').send({ path: '/trnsSales/saveSales', mode: 'result', resultCd: '921' }).expect(201);
  expect((await stack.sale(item.id, 1, 1000)).status).toBeGreaterThanOrEqual(400);
  expect((await prisma.device.findUniqueOrThrow({ where: { id: stack.deviceId } })).salesBlockedReason).toBe('RRA_OFFLINE_24H');
  note('A refusal with the offline-limit code (921 by default; the exact code on the official VSDC is to be confirmed with RRA) blocks sales until the next successful answer.');
});
