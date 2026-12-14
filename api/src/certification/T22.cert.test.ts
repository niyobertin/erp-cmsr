import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert, startStack } from './support.js';

cert('T22', 'Incoming purchases from RRA: accept and reject', '#70, #71, #74', async ({ stack, attach, note }) => {
  const sync = await stack.send('/api/v1/purchases/incoming/sync', {});
  expect(sync.body).toMatchObject({ resultCd: '000', received: 1 });
  attach('request.json', (await stack.simRequests('/trnsPurchase/selectTrnsPurchaseSales')).at(-1)!.body);
  expect((await stack.send('/api/v1/purchases/incoming/sync', {})).body).toMatchObject({ resultCd: '001', received: 0 }); // nothing new: pulled once
  const rows = await stack.call('get', '/api/v1/purchases/incoming?status=NEW');
  expect(rows.body.total).toBe(1);
  const id = rows.body.data[0].id as string;

  // Every line must be mapped to one of our items before it can be accepted.
  const missing = await stack.send(`/api/v1/purchases/incoming/${id}/accept`, {});
  expect(missing.status).toBe(422);
  expect(missing.body.error.code).toBe('ITEM_MAPPING_REQUIRED');
  const juice = await stack.item('T22 our juice', '5000');
  const accepted = await stack.send(`/api/v1/purchases/incoming/${id}/accept`, { lines: [{ itemSeq: 1, itemId: juice.id }] });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  expect(accepted.body).toMatchObject({ status: 'ACCEPTED', purchaseInvcNo: 1 });
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: juice.id } })).qty)).toBe(2);

  // savePurchases first, then stock in, then the remaining quantity: in that order to RRA.
  await stack.sim().delete('/__sim/requests');
  await stack.runOutbox();
  const paths = (await stack.simRequests()).map((row) => row.path);
  expect(paths.indexOf('/trnsPurchase/savePurchases')).toBeGreaterThanOrEqual(0);
  expect(paths.indexOf('/trnsPurchase/savePurchases')).toBeLessThan(paths.indexOf('/stock/saveStockItems'));
  expect(paths.indexOf('/stock/saveStockItems')).toBeLessThan(paths.indexOf('/stockMaster/saveStockMaster'));
  const saved = (await stack.simRequests('/trnsPurchase/savePurchases')).at(-1)!;
  expect(saved.body).toMatchObject({ regTyCd: 'A', rcptTyCd: 'P', pchsSttsCd: '02' });
  attach('response.json', { savePurchases: saved.body, simulatorPurchases: (await stack.simState()).purchases });
  note('Accepting books the purchase, puts 2 units into stock at cost excl. VAT and sends savePurchases (status 02) before the stock messages.');
  await stack.send(`/api/v1/purchases/incoming/${id}/accept`, {}).then((r) => expect(r.status).toBe(409)); // not twice

  // Rejecting (on another company's inbox): status 04 with the reason, no stock.
  const other = await startStack('CERT T22 reject');
  try {
    await other.initialize();
    await other.send('/api/v1/purchases/incoming/sync', {});
    const incoming = (await other.call('get', '/api/v1/purchases/incoming?status=NEW')).body.data[0].id as string;
    const rejected = await other.send(`/api/v1/purchases/incoming/${incoming}/reject`, { reason: 'Goods never delivered' });
    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({ status: 'REJECTED', reason: 'Goods never delivered' });
    await other.runOutbox();
    expect((await other.simRequests('/trnsPurchase/savePurchases')).at(-1)!.body).toMatchObject({ pchsSttsCd: '04' });
    attach('reject-request.json', (await other.simRequests('/trnsPurchase/savePurchases')).at(-1)!.body);
    note('Rejecting sends savePurchases with status 04 and the reason, and books nothing. (The exact status code for a rejection is still to be confirmed with RRA.)');
  } finally {
    await other.stop();
  }
});
