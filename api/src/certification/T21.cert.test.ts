import { expect } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T21', 'PLU report: sold quantities and stock left, by item and category', '#24', async ({ stack, attach, note }) => {
  const drinks = await prisma.category.create({ data: { companyId: stack.setup.company.id, name: 'Drinks' } });
  const cola = await stack.item('T21 cola', '1180');
  const rice = await stack.item('T21 rice', '2000');
  await prisma.item.update({ where: { id: cola.id }, data: { categoryId: drinks.id } });
  await stack.stock(cola.id, 50);
  await stack.stock(rice.id, 10);
  const first = await stack.sale(cola.id, 5, 5900);
  await stack.sale(rice.id, 1, 2000);
  await stack.send(`/api/v1/sales/invoices/${first.body.invoice.id}/refund`, { lines: [{ lineId: cola.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned one', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1180 }] });
  const day = toKigaliIsoDate();
  const byItem = (await stack.call('get', `/api/v1/reports/plu?from=${day}&to=${day}`)).body;
  const row = (name: string) => byItem.rows.find((r: { name: string }) => r.name === name);
  expect(row('T21 cola')).toMatchObject({ unitPrice: '1180.00', taxTyCd: 'B', taxRate: '18.00', qtySold: '5.000', qtyRefunded: '1.000', netQty: '4.000', amount: '4720.00', remainingStock: '46.000' });
  expect(row('T21 rice')).toMatchObject({ qtySold: '1.000', amount: '2000.00', remainingStock: '9.000' });
  attach('response.json', byItem);
  // Matches the invoice lines and the stock balances.
  const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: cola.id } });
  expect(row('T21 cola').remainingStock).toBe(Number(balance.qty).toFixed(3));
  const lines = await prisma.salesInvoiceLine.findMany({ where: { itemId: cola.id }, include: { invoice: { select: { receiptType: true } } } });
  expect(Number(row('T21 cola').amount)).toBe(lines.reduce((sum, l) => sum + Number(l.totalAmt) * (l.invoice.receiptType === 'REFUND' ? -1 : 1), 0));
  const byCategory = (await stack.call('get', `/api/v1/reports/plu?from=${day}&to=${day}&groupBy=category`)).body;
  expect(byCategory.rows.find((r: { name: string }) => r.name === 'Drinks')).toMatchObject({ qtySold: '5.000', netQty: '4.000', amount: '4720.00', remainingStock: '46.000' });
  note('Quantity, price, tax rate, amount and remaining stock per item match the invoice lines and the stock balances; the category view totals the same.');
});
