import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T13', 'Normal refund NR: limits, stock back and locked original', '#28, #57', async ({ stack, attach, note }) => {
  const item = await stack.item('T13 juice', '1000');
  await stack.stock(item.id, 10);
  const ns = await stack.sale(item.id, 2, 2000);
  const id = ns.body.invoice.id as string;
  const refund = (qty: number, key = 'Customer returned') =>
    stack.send(`/api/v1/sales/invoices/${id}/refund`, { lines: [{ lineId: item.id, qty }], refundReasonCd: '01', justification: key, recipientName: 'Buyer', payments: [{ methodCd: '01', amount: qty * 1000 }] });

  // More than was sold is refused; the stock only comes back for what is refunded.
  const over = await refund(3);
  expect(over.status).toBeGreaterThanOrEqual(400);
  attach('refusal.json', over.body.error);
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } })).qty)).toBe(8);
  const one = await refund(1);
  expect(one.status).toBe(201);
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } })).qty)).toBe(9);
  note('Refunding 3 of 2 sold is refused; refunding 1 returns 1 unit to stock (8 → 9).');

  // The rest can be refunded once; then nothing is left to refund (each line tracks its refunded quantity).
  expect((await refund(1)).status).toBe(201);
  expect((await refund(1)).status).toBeGreaterThanOrEqual(400);
  const lines = await prisma.salesInvoiceLine.findMany({ where: { invoiceId: id } });
  expect(lines.map((l) => [l.qty.toFixed(3), l.refundedQty.toFixed(3)])).toEqual([['2.000', '2.000']]);

  // An approved receipt cannot be modified: the database refuses, and the API has no edit route.
  await expect(prisma.salesInvoice.update({ where: { id }, data: { totAmt: '1.00' } })).rejects.toThrow();
  await stack.call('put', `/api/v1/sales/invoices/${id}`).send({ totAmt: 1 }).then((r) => expect(r.status).toBeGreaterThanOrEqual(404));
  attach('response.json', { refundedQtyPerLine: lines.map((l) => ({ qty: l.qty.toString(), refundedQty: l.refundedQty.toString() })), modificationRefused: true });
  note('The original stays an immutable record: changes are refused by the database trigger and there is no edit endpoint; corrections are refunds with a reference to it.');
});
