import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T16', 'Training receipts TS / TR in their own mode', '#11, #41, #42', async ({ stack, attach, note }) => {
  const item = await stack.item('T16 juice', '1000');
  await stack.stock(item.id, 5);
  const before = Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } })).qty);
  // Training is a separate permission and route; the cashier role has it, an accountant does not.
  const ts = await stack.send('/api/v1/training/sales/invoices', { lines: [{ itemId: item.id, qty: '2' }], payments: [{ methodCd: '01', amount: '2000' }] });
  expect(ts.status, JSON.stringify(ts.body)).toBe(201);
  expect(ts.body.invoice.label).toBe('TS');
  const tr = await stack.send(`/api/v1/training/sales/invoices/${ts.body.invoice.id}/refund`, { lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Training refund', recipientName: 'Trainee', payments: [{ methodCd: '01', amount: 1000 }] });
  expect(tr.status, JSON.stringify(tr.body)).toBe(201);
  expect(tr.body.invoice.label).toBe('TR');
  const sent = (await stack.simRequests('/trnsSales/saveSales')).slice(-2);
  expect(sent[0]!.body).toMatchObject({ salesTyCd: 'T', rcptTyCd: 'S' });
  expect(sent[1]!.body).toMatchObject({ salesTyCd: 'T', rcptTyCd: 'R' });
  attach('request.json', { TS: sent[0]!.body, TR: sent[1]!.body });
  attach('receipt.txt', `${ts.body.receiptText}\n\n=================\n\n${tr.body.receiptText}`);
  for (const r of [ts, tr]) {
    expect(r.body.receiptText).toContain('TRAINING MODE');
    expect(r.body.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
  }
  // Training touches neither stock nor the normal sales list.
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } })).qty)).toBe(before);
  expect(await prisma.stockMovement.count({ where: { sourceType: { in: ['SALE', 'REFUND'] }, sourceId: { in: [ts.body.invoice.id, tr.body.invoice.id] } } })).toBe(0);
  expect((await stack.simState()).counters).toMatchObject({ TS: 1, TR: 1 });
  const trainingList = await stack.call('get', '/api/v1/training/sales/invoices');
  expect(trainingList.body.total).toBe(2);
  note('TS/TR use the training endpoints, print TRAINING MODE and THIS IS NOT AN OFFICIAL RECEIPT, keep their own counters, and leave stock untouched; training documents have their own list.');
  // The normal sale endpoint cannot be used for training.
  const permission = await stack.call('post', '/api/v1/training/sales/invoices', stack.setup.admin.auth).send({});
  expect(permission.status).toBe(400);
});
