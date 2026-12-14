import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T12', 'Normal refund NR: reference, minus signs and counters', '#9, #56, #57', async ({ stack, attach, note }) => {
  const item = await stack.item('T12 juice', '1180');
  await stack.stock(item.id, 20);
  const ns = await stack.sale(item.id, 3, 3540);
  expect(ns.status).toBe(201);
  const nr = await stack.send(`/api/v1/sales/invoices/${ns.body.invoice.id}/refund`, {
    lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Customer returned one bottle', recipientName: 'Jean Buyer', payments: [{ methodCd: '01', amount: 1180 }],
  });
  expect(nr.status, JSON.stringify(nr.body)).toBe(201);
  expect(nr.body.invoice).toMatchObject({ label: 'NR', status: 'APPROVED' });

  const sent = (await stack.simRequests('/trnsSales/saveSales')).at(-1)!;
  expect(sent.body).toMatchObject({ rcptTyCd: 'R', salesTyCd: 'N' });
  expect(Number(sent.body.orgInvcNo)).toBe(ns.body.invoice.invcNo); // refers to the original sale
  attach('request.json', sent.body);
  attach('receipt.txt', nr.body.receiptText);
  // The refund receipt prints REFUND, the original receipt number, and every amount with a minus sign.
  expect(nr.body.receiptText).toContain('REFUND');
  expect(nr.body.receiptText).toMatch(/REF\. NORMAL RECEIPT#/);
  expect(nr.body.receiptText).toMatch(/TOTAL\s+-1180\.00/);
  expect(nr.body.receiptText).toMatch(/TOTAL TAX\s+-180\.00/);
  expect(nr.body.receiptText).toContain('NR');
  note('The NR request has receipt type R and orgInvcNo = the sale; the printed refund shows REFUND, the reference to the original and a minus sign on every amount.');

  const state = await stack.simState();
  expect(state.counters).toMatchObject({ NS: 1, NR: 1 });
  expect(state.totalReceipts).toBe(2);
  const stored = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: nr.body.invoice.id }, include: { signature: true } });
  expect(stored.signature).toMatchObject({ rcptNo: 1, totRcptNo: 2, label: 'NR' });
  attach('response.json', stored.vsdcResponse);
  note('NR counters: 1/2 NR (its own counter, shared total counter).');
});
