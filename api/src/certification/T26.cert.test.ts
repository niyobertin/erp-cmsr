import { expect } from 'vitest';
import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T26', 'Detailed reports and the VAT summary reconcile', '#25', async ({ stack, attach, note }) => {
  const item = await stack.item('T26 juice', '1180');
  await stack.stock(item.id, 20);
  const first = await stack.sale(item.id, 2, 2360);
  await stack.sale(item.id, 1, 1180);
  await stack.send(`/api/v1/sales/invoices/${first.body.invoice.id}/refund`, { lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned one', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1180 }] });
  const supplier = await prisma.supplier.create({ data: { companyId: stack.setup.company.id, name: 'T26 supplier' } });
  const bought = await stack.send('/api/v1/purchases', { supplierId: supplier.id, purchaseDate: toKigaliIsoDate(), paymentTypeCd: '01', lines: [{ itemId: item.id, qty: 10, unitPrice: 1180 }] });
  expect(bought.status).toBe(201);
  const day = toKigaliIsoDate();
  const get = (kind: string, query = '') => stack.call('get', `/api/v1/reports/detailed/${kind}?from=${day}&to=${day}${query}`);

  const sales = (await get('sales')).body;
  expect(sales.rows.map((r: { type: string }) => r.type)).toEqual(['NS', 'NS', 'NR']);
  expect(sales.totals).toEqual({ net: '2000.00', vat: '360.00', total: '2360.00' });
  const invoices = await prisma.salesInvoice.findMany({ where: { deviceId: stack.deviceId, status: { in: ['APPROVED', 'REFUNDED'] } } });
  expect(Number(sales.totals.total)).toBe(invoices.reduce((sum, i) => sum + Number(i.totAmt) * (i.receiptType === 'REFUND' ? -1 : 1), 0));
  attach('sales-report.json', sales);

  const purchases = (await get('purchases')).body;
  expect(purchases.totals).toMatchObject({ total: '11800.00', vat: '1800.00' });
  const vat = (await get('vat', '&groupBy=day')).body;
  expect(vat.rows).toEqual([expect.objectContaining({ period: day, outVat: '360.00', inVat: '1800.00', payable: '-1440.00' })]);
  attach('vat-report.json', vat);

  const stock = (await get('stock', `&itemId=${item.id}`)).body;
  expect(stock.rows.length).toBeGreaterThan(0);
  expect(stock.totals.qtyIn).not.toBe('0.000');
  const items = (await stack.call('get', '/api/v1/reports/detailed/items?q=T26')).body;
  expect(items.rows[0]).toMatchObject({ name: 'T26 juice', stock: '28.000' }); // 20 in, 3 sold, 1 refunded, 10 bought
  attach('response.json', { stockRows: stock.rows.length, itemStock: items.rows[0].stock });
  // Export formats of the same table.
  for (const format of ['csv', 'xls', 'pdf']) {
    const file = await stack.call('get', `/api/v1/reports/detailed/sales?from=${day}&to=${addDaysIso(day, 0)}&format=${format}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status, format).toBe(200);
    expect((file.body as Buffer).length).toBeGreaterThan(50);
  }
  note('Sales and purchases totals equal the invoices and purchases; output VAT 360.00 against input VAT 1800.00 gives a VAT credit of 1440.00; the same table exports to CSV, Excel and PDF.');
});
