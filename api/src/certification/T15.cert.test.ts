import { expect } from 'vitest';
import { cert } from './support.js';

cert('T15', 'Copy receipts CS / CR', '#10, #29, #30, #40, #54, #55', async ({ stack, attach, note }) => {
  const item = await stack.item('T15 juice', '1180');
  await stack.stock(item.id, 10);
  const ns = await stack.sale(item.id, 2, 2360);
  const nr = await stack.send(`/api/v1/sales/invoices/${ns.body.invoice.id}/refund`, { lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Customer returned one', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1180 }] });
  const cs = await stack.send(`/api/v1/sales/invoices/${ns.body.invoice.id}/copy`, {});
  const cr = await stack.send(`/api/v1/sales/invoices/${nr.body.invoice.id}/copy`, {});
  expect(cs.status, JSON.stringify(cs.body)).toBe(201);
  expect(cr.status, JSON.stringify(cr.body)).toBe(201);
  expect([cs.body.invoice.label, cr.body.invoice.label]).toEqual(['CS', 'CR']);

  const sentCs = (await stack.simRequests('/trnsSales/saveSales')).at(-2)!;
  const sentCr = (await stack.simRequests('/trnsSales/saveSales')).at(-1)!;
  expect(sentCs.body).toMatchObject({ salesTyCd: 'C', rcptTyCd: 'S' });
  expect(sentCr.body).toMatchObject({ salesTyCd: 'C', rcptTyCd: 'R' });
  attach('request.json', { CS: sentCs.body, CR: sentCr.body });
  attach('receipt.txt', `${cs.body.receiptText}\n\n=================\n\n${cr.body.receiptText}`);
  for (const copy of [cs, cr]) {
    expect(copy.body.receiptText).toContain('COPY');
    expect(copy.body.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
  }
  // Same sales information as the original (items, amounts, tax); only the label and counters differ.
  expect(cs.body.invoice.totals).toEqual(ns.body.invoice.totals);
  expect(cr.body.invoice.totals).toEqual(nr.body.invoice.totals);
  expect(cr.body.receiptText).toMatch(/TOTAL\s+-1180\.00/);
  expect((await stack.simState()).counters).toMatchObject({ NS: 1, NR: 1, CS: 1, CR: 1 });
  note('CS and CR re-send the same sales data with sales type C; the printout carries COPY and THIS IS NOT AN OFFICIAL RECEIPT, and a copy of a refund keeps its minus signs.');
  // A copy of a copy is not allowed.
  await stack.send(`/api/v1/sales/invoices/${cs.body.invoice.id}/copy`, {}).then((r) => expect(r.status).toBeGreaterThanOrEqual(400));
});
