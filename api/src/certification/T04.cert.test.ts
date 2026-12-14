import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T04', 'Restore items from RRA (selectItems)', '#64', async ({ stack, attach, note }) => {
  const created = await stack.send('/api/v1/items', { itemClsCd: '5059690800', itemTyCd: 'FINISHED_PRODUCT', name: 'T04 restored juice', originCountry: 'RW', pkgUnitCd: 'NT', qtyUnitCd: 'U', taxTyCd: 'B', defaultPrice: '700.00' });
  expect(created.status).toBe(201);
  await stack.runOutbox();
  expect((await stack.simState()).items).toContain(created.body.itemCd);

  // The local copy drifts (items can never be deleted, so a damaged catalogue is a changed one); RRA's copy is rebuilt over it.
  await prisma.item.updateMany({ where: { companyId: stack.setup.company.id }, data: { name: 'Locally damaged name', defaultPrice: '1.00' } });
  const restored = await stack.send('/api/v1/items/restore-from-rra', {});
  expect(restored.status, JSON.stringify(restored.body)).toBe(200);
  expect(restored.body).toMatchObject({ created: 0, updated: 1 });
  attach('response.json', restored.body);
  const asked = (await stack.simRequests('/items/selectItems')).at(-1)!;
  expect(asked.body).toMatchObject({ tin: stack.setup.company.tin, bhfId: '00', lastReqDt: '20000101000000' });
  attach('request.json', asked.body);
  const item = await prisma.item.findFirstOrThrow({ where: { companyId: stack.setup.company.id } });
  expect(item).toMatchObject({ itemCd: created.body.itemCd, name: 'T04 restored juice', syncStatus: 'SENT' });
  expect(Number(item.defaultPrice)).toBe(700);
  // The next generated code continues after the highest restored one.
  const next = await stack.send('/api/v1/items', { itemClsCd: '5059690800', itemTyCd: 'FINISHED_PRODUCT', name: 'T04 next', originCountry: 'RW', pkgUnitCd: 'NT', qtyUnitCd: 'U', taxTyCd: 'B', defaultPrice: '100.00' });
  expect(next.body.itemCd).toBe('RW2NTU0000002');
  note('selectItems with the oldest request date returned the item; the damaged local name and price were rebuilt from RRA (same code, SENT) and numbering continues at max + 1. Items are never deleted, so a full reinstall is covered by items.sync.test.ts (empty install).');
});
