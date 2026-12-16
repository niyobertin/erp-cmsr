import { vi } from 'vitest';
import { businessDay } from '../modules/reports/xz.service.js';
import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T20', 'X and Z daily reports', '#20', async ({ stack, attach, note }) => {
  const item = await stack.item('T20 juice', '1180');
  await stack.stock(item.id, 30);
  const s1 = await stack.sale(item.id, 2, 2360);
  await stack.sale(item.id, 1, 1180);
  await stack.send(`/api/v1/sales/invoices/${s1.body.invoice.id}/refund`, { lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned one', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1180 }] });

  const x = await stack.call('get', '/api/v1/reports/x');
  expect(x.status, JSON.stringify(x.body)).toBe(200);
  const data = x.body.data;
  for (const field of ['tradeName', 'tin', 'reportType', 'generatedAt', 'cisDesignation', 'mrc', 'nsTotal', 'nsTotalByGroup', 'nsCount', 'nrTotal', 'nrCount', 'taxableByRate', 'taxByRate', 'openingDeposit', 'itemsSold', 'copies', 'training', 'proforma', 'paymentsByMethod', 'discounts', 'otherReductions', 'incompleteSales']) {
    expect(data, field).toHaveProperty(field);
  }
  expect(data).toMatchObject({ reportType: 'X', nsTotal: '3540.00', nsCount: 2, nrTotal: '1180.00', nrCount: 1, itemsSold: '3' });
  const invoices = await prisma.salesInvoice.findMany({ where: { deviceId: stack.deviceId, status: { in: ['APPROVED', 'REFUNDED'] } } });
  expect(Number(data.nsTotal)).toBe(invoices.filter((i) => i.receiptType === 'SALE').reduce((sum, i) => sum + Number(i.totAmt), 0));
  attach('x-report.txt', x.body.printedText);
  attach('x-report.json', data);
  expect(await prisma.zReport.count({ where: { deviceId: stack.deviceId } })).toBe(0); // X resets nothing
  note('All the X report fields are present and reconcile with the signed receipts; the X report changes nothing.');

  const z1 = await stack.send('/api/v1/reports/z', {});
  expect(z1.status).toBe(201);
  expect(z1.body).toMatchObject({ reportNo: 1 });
  attach('z-report-1.txt', z1.body.printedText);
  // The Z number is the rptNo of the receipts that follow; the next X starts after the Z.
  const after = await stack.sale(item.id, 1, 1180);
  expect(after.status).toBe(201);
  const sent = (await stack.simRequests('/trnsSales/saveSales')).at(-1)!;
  expect(sent.body.receipt).toMatchObject({ rptNo: 2 });
  attach('request.json', sent.body);
  expect((await stack.call('get', '/api/v1/reports/x')).body.data).toMatchObject({ nsCount: 1, nsTotal: '1180.00' });
  // A skipped day: the next Z covers everything since the previous one, with no gap.
  await stack.sale(item.id, 1, 1180);
  // The Z is daily: a second one the same day is refused. The next close happens on the next business day.
  expect((await stack.send('/api/v1/reports/z', {})).status).toBe(409);
  const tomorrow = vi.spyOn(businessDay, 'today').mockReturnValue('2099-01-01');
  const z2 = await stack.send('/api/v1/reports/z', {});
  tomorrow.mockRestore();
  expect(z2.body.periodFrom).toBe(z1.body.periodTo);
  expect(z2.body.data).toMatchObject({ nsCount: 2, nsTotal: '2360.00', reportNo: 2 });
  attach('z-report-2.txt', z2.body.printedText);
  attach('response.json', { z1: { reportNo: 1, periodTo: z1.body.periodTo }, z2: { reportNo: 2, periodFrom: z2.body.periodFrom } });
  expect(await prisma.electronicJournal.count({ where: { deviceId: stack.deviceId, label: 'Z' } })).toBe(2);
  note('Z #1 numbers the period; receipts after it carry rptNo 2; Z #2 starts exactly where Z #1 ended and is written to the electronic journal.');
});
