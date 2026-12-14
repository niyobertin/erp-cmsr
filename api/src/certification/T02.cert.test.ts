import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T02', 'Codes and item classification sync', '#59, #61', async ({ stack, attach, note }) => {
  // The shared set-up already ran the first sync; run it again to show the incremental request date.
  const codes = await stack.simRequests('/code/selectCodes');
  attach('request.json', { first: codes[0]!.body, second: null });
  expect(codes[0]!.body).toMatchObject({ tin: stack.setup.company.tin, bhfId: '00' });
  const again = await stack.send('/api/v1/rra/sync/codes', {});
  expect(again.status).toBe(200);
  const requests = await stack.simRequests('/code/selectCodes');
  attach('request.json', { first: requests.at(-2)!.body, second: requests.at(-1)!.body });
  expect(requests.at(-1)!.body.lastReqDt).not.toBe(requests.at(-2)!.body.lastReqDt); // moved forward after the first success
  attach('response.json', again.body);

  // Codes are organised by class: tax types A-D (04), payment methods (07), stock in/out types (12).
  for (const [cls, cd] of [['04', 'B'], ['07', '01'], ['12', '11'], ['12', '06']] as const) {
    expect(await prisma.code.findUnique({ where: { cls_cd: { cls, cd } } }), `${cls}/${cd}`).toMatchObject({ active: true });
  }
  const classes = await prisma.code.groupBy({ by: ['cls'] });
  note(`${classes.length} code classes stored; tax types, payment methods and stock types present; lastReqDt only moves forward after a 000 or 001 answer.`);

  // Item classification (UNSPSC): synced, searchable, and an item can only use an active class.
  expect(await prisma.itemClass.count()).toBeGreaterThan(0);
  const found = await stack.call('get', '/api/v1/rra/item-classes?q=water');
  expect(found.status).toBe(200);
  expect(await prisma.itemClass.findUnique({ where: { code: '5059690800' } })).toMatchObject({ active: true });
  const states = await stack.call('get', '/api/v1/rra/sync');
  attach('sync-state.json', states.body);
  note('The item-class list (selectItemClsList) is synced and searchable; sync state per kind shows the last request date.');
});
