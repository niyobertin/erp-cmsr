import { expect } from 'vitest';
import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';
import { prisma } from '../lib/prisma.js';
import { getRedis } from '../lib/redis.js';
import { checkAllDevices } from '../worker/health.js';
import { cert } from './support.js';

cert('T11', 'VSDC down: no receipt of any type is issued', '#16, #22', async ({ stack, attach, note }) => {
  const item = await stack.item('T11 juice', '1000');
  await stack.stock(item.id, 20);
  const normal = await stack.sale(item.id, 1, 1000);
  expect(normal.status).toBe(201);

  // The VSDC stops answering: the health check turns the status BLOCKED within one run.
  await stack.sim().post('/__sim/scenarios').send({ path: '/code/selectCodes', mode: 'down', times: 20 }).expect(201);
  await checkAllDevices({ db: prisma, redis: getRedis(), timeoutMs: 800, retryMs: 20 });
  const health = await stack.call('get', '/api/v1/vsdc/health');
  attach('response.json', health.body);
  expect(health.body.status).toBe('BLOCKED');

  const tries: Record<string, number> = {};
  const attempt = async (label: string, run: Promise<{ status: number; body: { error?: { code?: string } } }>) => {
    const res = await run;
    tries[label] = res.status;
    expect(res.status, label).toBe(423);
    expect(res.body.error?.code, label).toBe('VSDC_BLOCKED');
  };
  const cart = { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1000' }] };
  await attempt('NS', stack.send('/api/v1/sales/invoices', cart));
  await attempt('TS', stack.send('/api/v1/training/sales/invoices', cart));
  await attempt('PS', stack.send('/api/v1/proformas', { lines: cart.lines, validUntil: addDaysIso(toKigaliIsoDate(), 5) }));
  await attempt('NR', stack.send(`/api/v1/sales/invoices/${normal.body.invoice.id}/refund`, { lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Customer returned the goods', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1000 }] }));
  await attempt('CS', stack.send(`/api/v1/sales/invoices/${normal.body.invoice.id}/copy`, {}));
  attach('blocked-requests.json', tries);
  note('With the VSDC unreachable every receipt type (NS, TS, PS, NR, CS) answers 423 VSDC_BLOCKED and no request reaches it.');

  // Back up: the next health check clears it and sales resume.
  await stack.sim().delete('/__sim/scenarios');
  await checkAllDevices({ db: prisma, redis: getRedis(), timeoutMs: 2000, retryMs: 20 });
  expect((await stack.call('get', '/api/v1/vsdc/health')).body.status).toBe('OK');
  expect((await stack.sale(item.id, 1, 1000)).status).toBe(201);
  note('Once the VSDC answers again the status is OK and sales resume.');
});
