import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T09', 'Split payments: every means of payment is registered', '#26', async ({ stack, attach, note }) => {
  const item = await stack.item('T09 juice', '1000');
  await stack.stock(item.id, 20);
  // 2,500 = 1,500 cash + 1,000 mobile money on one receipt.
  const sold = await stack.send('/api/v1/sales/invoices', {
    lines: [{ itemId: item.id, qty: '2.5' }],
    payments: [{ methodCd: '01', amount: '1500' }, { methodCd: '06', amount: '1000', reference: 'MOMO-123' }],
  });
  expect(sold.status, JSON.stringify(sold.body)).toBe(201);
  const payments = await prisma.invoicePayment.findMany({ where: { invoiceId: sold.body.invoice.id }, orderBy: { methodCd: 'asc' } });
  expect(payments.map((p) => [p.methodCd, p.amount.toFixed(2), p.reference])).toEqual([['01', '1500.00', null], ['06', '1000.00', 'MOMO-123']]);
  const sent = (await stack.simRequests('/trnsSales/saveSales')).at(-1)!;
  attach('request.json', sent.body);
  attach('receipt.txt', sold.body.receiptText);
  expect(sold.body.receiptText).toMatch(/CASH\s+1500\.00/);
  expect(sold.body.receiptText).toMatch(/MOBILE MONEY\s+1000\.00/);
  note('Both tenders are stored on the invoice and printed; the saveSales request carries the main payment type.');
  // Payments must add up to the total.
  const short = await stack.send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '1' }], payments: [{ methodCd: '01', amount: '400' }] });
  expect(short.status).toBe(422);
  note('Payments that do not cover the total are refused (422).');
});
