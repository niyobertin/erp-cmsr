import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T06', 'Normal sale NS: exact VSDC request, signature, receipt and counters', '#8, #14, #15, #69', async ({ stack, attach, note }) => {
  const item = await stack.item('T06 juice', '1180', 'B');
  await stack.stock(item.id, 20);
  const first = await stack.sale(item.id, 2, 2360);
  expect(first.status, JSON.stringify(first.body)).toBe(201);
  const invoice = first.body.invoice;
  expect(invoice).toMatchObject({ label: 'NS', status: 'APPROVED' });
  expect(invoice.totals).toMatchObject({ taxblAmtB: '2360.00', taxAmtB: '360.00', totAmt: '2360.00' });

  // The exact request the VSDC received.
  const sent = (await stack.simRequests('/trnsSales/saveSales')).at(-1)!;
  expect(sent.resultCd).toBe('000');
  expect(sent.body).toMatchObject({ tin: stack.setup.company.tin, bhfId: '00', salesTyCd: 'N', rcptTyCd: 'S', totItemCnt: 1 });
  expect(Number(sent.body.totAmt)).toBe(2360);
  expect(Number(sent.body.taxblAmtB)).toBe(2360);
  expect(Number(sent.body.taxAmtB)).toBe(360);
  expect((sent.body.itemList as unknown[]).length).toBe(1);
  expect(sent.body.receipt).toMatchObject({ rptNo: 1, trdeNm: stack.setup.company.tradeName });
  attach('request.json', sent.body);

  // What the VSDC answered is what the CIS stored and printed.
  const stored = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice.id }, include: { signature: true } });
  expect(stored.signature).toMatchObject({ rcptNo: 1, totRcptNo: 1, label: 'NS' });
  attach('response.json', stored.vsdcResponse);
  const device = await prisma.device.findUniqueOrThrow({ where: { id: stack.deviceId } });
  expect(first.body.receiptText).toContain('1/1 NS');
  expect(first.body.receiptText).toContain(device.sdcId!);
  attach('receipt.txt', first.body.receiptText);
  note('The saveSales request carries the sale type N, receipt type S, the tax-label totals and one item line; the 000 answer provides the signature, SDC id and counters printed on the receipt.');

  // The counters run 1, 2, 3 … and the total counter counts every receipt type.
  const second = await stack.sale(item.id, 1, 1180);
  expect(second.status).toBe(201);
  expect(second.body.receiptText).toContain('2/2 NS');
  expect((await stack.simState()).counters.NS).toBe(2);
  note('A second sale is 2/2 NS: receipt counters start at 1 and increase by 1 per transaction.');

  // A value cannot be registered without the goods, quantity and price (#27).
  for (const [label, lines] of [['no lines', []], ['zero quantity', [{ itemId: item.id, qty: '0' }]]] as const) {
    const refused = await stack.send('/api/v1/sales/invoices', { lines, payments: [{ methodCd: '01', amount: '1000' }] });
    expect(refused.status, label).toBe(400);
  }
  const calls = (await stack.simRequests('/trnsSales/saveSales')).length;
  expect(calls).toBe(2); // the refused carts never reached the VSDC

  // A price discount is applied before tax, shown, and sent per line (#39).
  const discounted = await stack.send('/api/v1/sales/invoices', { lines: [{ itemId: item.id, qty: '1', discountRate: 10 }], payments: [{ methodCd: '01', amount: '1062' }] });
  expect(discounted.status, JSON.stringify(discounted.body)).toBe(201);
  expect(discounted.body.invoice.totals).toMatchObject({ totAmt: '1062.00', totDiscount: '118.00' });
  const line = ((await stack.simRequests('/trnsSales/saveSales')).at(-1)!.body.itemList as Record<string, unknown>[])[0]!;
  expect(Number(line.dcRt)).toBe(10);
  expect(Number(line.dcAmt)).toBe(118);
  attach('request-discount.json', (await stack.simRequests('/trnsSales/saveSales')).at(-1)!.body);
  note('Carts without lines or with a zero quantity are refused before the VSDC is called; a 10 % line discount gives 1062.00 with 118.00 discount, sent as dcRt/dcAmt on the item line.');
});
