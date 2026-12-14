import { expect } from 'vitest';
import { addDaysIso, toKigaliIsoDate } from '@cmsr/shared';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T17', 'Proforma PS: signed quotation, no stock, convertible', '#12, #43', async ({ stack, attach, note }) => {
  const item = await stack.item('T17 juice', '1000');
  await stack.stock(item.id, 5);
  const validUntil = addDaysIso(toKigaliIsoDate(), 10);
  const ps = await stack.send('/api/v1/proformas', { lines: [{ itemId: item.id, qty: '2' }], validUntil });
  expect(ps.status, JSON.stringify(ps.body)).toBe(201);
  expect(ps.body.invoice).toMatchObject({ label: 'PS', validUntil, proformaStatus: 'OPEN' });
  const sent = (await stack.simRequests('/trnsSales/saveSales')).at(-1)!;
  expect(sent.body).toMatchObject({ salesTyCd: 'P', rcptTyCd: 'S' });
  attach('request.json', sent.body);
  attach('receipt.txt', ps.body.receiptText);
  expect(ps.body.receiptText).toContain('PROFORMA');
  expect(ps.body.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } })).qty)).toBe(5);
  note('PS is signed by the VSDC (sales type P), prints PROFORMA and the not-official text, and moves no stock.');

  // Converting it to a real sale signs a normal NS and closes the proforma.
  const pdf = await stack.call('get', `/api/v1/proformas/${ps.body.invoice.id}/pdf`);
  expect(pdf.status).toBe(200);
  const converted = await stack.send(`/api/v1/proformas/${ps.body.invoice.id}/convert`, { payments: [{ methodCd: '01', amount: '2000' }] });
  expect(converted.status, JSON.stringify(converted.body)).toBe(201);
  expect(converted.body.invoice.label).toBe('NS');
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: item.id } })).qty)).toBe(3);
  expect((await prisma.proformaMeta.findFirstOrThrow({ where: { invoiceId: ps.body.invoice.id } })).status).toBe('CONVERTED');
  attach('response.json', { converted: converted.body.invoice.label, proformaStatus: 'CONVERTED' });
  note('Converting the proforma issues a normal NS, takes the stock (5 → 3) and marks the proforma CONVERTED; the A4 PDF of the proforma downloads.');
});
