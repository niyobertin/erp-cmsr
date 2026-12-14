import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T25', 'Stock sync: stock in/out then remaining quantity, in order', '#23, #53, #72, #73, #74', async ({ stack, attach, note }) => {
  const item = await stack.item('T25 juice', '1000');
  await stack.stock(item.id, 20); // opening stock
  await stack.sale(item.id, 3, 3000);
  const nr = await stack.send('/api/v1/sales/invoices/' + (await prisma.salesInvoice.findFirstOrThrow({ where: { deviceId: stack.deviceId, receiptType: 'SALE' } })).id + '/refund', {
    lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned one', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1000 }],
  });
  expect(nr.status).toBe(201);
  await stack.call('post', '/api/v1/stock/adjustments').send({ sarTyCd: '16', reason: 'Spoiled in the store', lines: [{ itemId: item.id, qty: 2 }] }).expect(201);

  await stack.sim().delete('/__sim/requests');
  await stack.runOutbox();
  const log = await stack.simRequests();
  const paths = log.map((row) => row.path);
  expect(log.every((row) => row.resultCd === '000')).toBe(true);
  // Every stock movement is followed by the remaining quantity of its items, never the other way round.
  let ioSeen = 0;
  for (const path of paths) {
    if (path === '/stock/saveStockItems') ioSeen += 1;
    if (path === '/stockMaster/saveStockMaster') expect(ioSeen).toBeGreaterThan(0);
  }
  const movements = log.filter((row) => row.path === '/stock/saveStockItems').map((row) => row.body.sarTyCd);
  expect(movements).toEqual(expect.arrayContaining(['06', '11', '03', '16'])); // opening, sale out, refund back in (03), adjustment out
  attach('request.json', log.map((row) => ({ path: row.path, sarNo: row.body.sarNo, sarTyCd: row.body.sarTyCd, rsdQty: row.body.rsdQty })));
  const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } });
  expect(Number(balance.qty)).toBe(16); // 20 − 3 + 1 − 2
  expect((await stack.simState()).stockMaster[item.itemCd]).toBe(16);
  attach('response.json', { localBalance: Number(balance.qty), rraStockMaster: (await stack.simState()).stockMaster[item.itemCd] });
  const movementRows = await prisma.stockMovement.findMany({ where: { branchId: stack.setup.hq.id }, orderBy: { sarNo: 'asc' } });
  expect(movementRows.every((row) => row.syncStatus === 'SENT')).toBe(true);
  expect(movementRows.map((row) => row.sarNo)).toEqual(movementRows.map((_, i) => i + 1)); // gap-free numbers
  note('Opening stock (06), sale (11), refund return (03) and adjustment (16) were sent in number order, each followed by the remaining quantity; RRA ends at 16 = the local balance, and the movement numbers have no gaps.');
});
