import { expect } from 'vitest';
import { toKigaliIsoDate } from '@cmsr/shared';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T23', 'Manual purchases and purchase returns', '#23, #71, #72', async ({ stack, attach, note }) => {
  const supplier = await prisma.supplier.create({ data: { companyId: stack.setup.company.id, name: 'Local farm (no EBM)' } });
  const maize = await stack.item('T23 maize', '1180');
  const created = await stack.send('/api/v1/purchases', { supplierId: supplier.id, purchaseDate: toKigaliIsoDate(), paymentTypeCd: '01', supplierInvoiceNo: 77, lines: [{ itemId: maize.id, qty: 10, unitPrice: 1180 }] });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  expect(created.body).toMatchObject({ receiptTypeCd: 'P', registrationType: 'M', status: 'APPROVED', totalAmount: '11800.00', totTaxAmt: '1800.00' });
  const balance = await prisma.stockBalance.findFirstOrThrow({ where: { itemId: maize.id } });
  expect(balance.qty.toFixed(3)).toBe('10.000');
  expect(balance.avgCost.toFixed(2)).toBe('1000.00'); // cost excludes VAT
  await stack.runOutbox();
  const saved = (await stack.simRequests('/trnsPurchase/savePurchases')).at(-1)!;
  expect(saved.body).toMatchObject({ regTyCd: 'M', rcptTyCd: 'P', totAmt: 11800 });
  attach('request.json', saved.body);
  note('A manual purchase (no EBM supplier) is booked: stock in at cost excl. VAT 1000.00 per unit, savePurchases with regTyCd M.');

  // A return: its own document, stock out, never more than was bought.
  const ret = await stack.send(`/api/v1/purchases/${created.body.id}/return`, { reason: 'Damaged bags', lines: [{ itemSeq: 1, qty: 3 }] });
  expect(ret.status, JSON.stringify(ret.body)).toBe(201);
  expect(ret.body).toMatchObject({ receiptTypeCd: 'R' });
  expect(Number((await prisma.stockBalance.findFirstOrThrow({ where: { itemId: maize.id } })).qty)).toBe(7);
  await stack.runOutbox();
  const returned = (await stack.simRequests('/trnsPurchase/savePurchases')).at(-1)!;
  expect(returned.body).toMatchObject({ rcptTyCd: 'R' });
  attach('return-request.json', returned.body);
  const tooMuch = await stack.send(`/api/v1/purchases/${created.body.id}/return`, { reason: 'More damage', lines: [{ itemSeq: 1, qty: 8 }] });
  expect(tooMuch.status).toBe(422);
  await stack.send(`/api/v1/purchases/${ret.body.id}/return`, { reason: 'Return of a return', lines: [{ itemSeq: 1, qty: 1 }] }).then((r) => expect(r.status).toBe(422));
  attach('response.json', { returnStatus: ret.body.status, overReturn: tooMuch.body.error });
  note('Returning 3 takes 3 units out (10 → 7) and sends the return to RRA; returning more than was bought, or a return of a return, is refused.');
});
