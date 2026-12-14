import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T10', 'Sales above the stock on hand are blocked', '#53', async ({ stack, attach, note }) => {
  const item = await stack.item('T10 juice', '1000');
  await stack.stock(item.id, 3);
  const check = await stack.call('get', `/api/v1/sales/stock-check?lines=${item.id}:5`);
  expect(check.status).toBe(200);
  expect(check.body.lines[0]).toMatchObject({ itemId: item.id, sufficient: false });
  attach('response.json', check.body);

  const refused = await stack.sale(item.id, 5, 5000);
  expect(refused.status).toBe(422);
  expect(refused.body.error.code).toBe('INSUFFICIENT_STOCK');
  expect((await stack.simRequests('/trnsSales/saveSales')).length).toBe(0); // the VSDC was never asked
  const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } });
  expect(Number(balance.qty)).toBe(3);
  note('Asking for 5 with 3 on hand: stock-check says insufficient, the sale is refused (INSUFFICIENT_STOCK) before the VSDC is called, and the balance stays 3.');

  const exact = await stack.sale(item.id, 3, 3000);
  expect(exact.status).toBe(201);
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } })).qty)).toBe(0);
  attach('receipt.txt', exact.body.receiptText);
  note('Selling exactly what is on hand works and the balance reaches 0.');
});
