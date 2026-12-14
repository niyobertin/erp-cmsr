import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T24', 'Imports: request date rule, mapping and approval', '#66, #67, #68, #74', async ({ stack, attach, note }) => {
  const sync = await stack.send('/api/v1/rra/sync/imports', {});
  expect(sync.status, JSON.stringify(sync.body)).toBe(200);
  expect(sync.body).toMatchObject({ resultCd: '000' });
  expect(sync.body.received).toBeGreaterThan(0);
  attach('request.json', (await stack.simRequests('/imports/selectImportItems')).at(-1)!.body);
  const list = await stack.call('get', '/api/v1/imports');
  expect(list.body.total).toBeGreaterThan(0);
  const first = list.body.data[0];
  expect(first).toMatchObject({ statusCd: '2' });
  attach('response.json', first);

  // A request date older than the last one RRA served is refused.
  const old = await stack.send('/api/v1/rra/sync/imports', { lastReqDt: '20150101000000' });
  expect(old.status).toBe(422);
  expect(old.body.error.code).toBe('REQUEST_DATE_TOO_OLD');
  note('The declaration list is pulled with the stored request date; an older request date is refused locally (REQUEST_DATE_TOO_OLD, rule #67).');

  // Map to an item with the landed cost, approve: stock in and the status update to RRA.
  const item = await stack.item('T24 beans', '1000');
  const mapped = await stack.send(`/api/v1/imports/${first.id}/map`, { itemId: item.id, landedCost: '3500000', conversionFactor: 1 });
  expect(mapped.status, JSON.stringify(mapped.body)).toBe(200);
  const approved = await stack.send(`/api/v1/imports/${first.id}/approve`, { remark: 'Cleared at customs' });
  expect(approved.status, JSON.stringify(approved.body)).toBe(200);
  expect(approved.body).toMatchObject({ statusCd: '3' });
  await stack.runOutbox();
  const update = (await stack.simRequests('/imports/updateImportItems')).at(-1)!;
  expect(update.body).toMatchObject({ imptItemSttsCd: '3' });
  attach('update-request.json', update.body);
  const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } });
  expect(Number(balance.qty)).toBeGreaterThan(0);
  expect((await stack.simState()).importStatus).toBeTruthy();
  note('Mapping gives the landed cost; approving moves stock in (movement 01) and sends updateImportItems with status 3 before the stock messages.');
});
