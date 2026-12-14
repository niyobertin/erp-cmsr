import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T08', 'Purchase code and client identification on a sale', '#35, #37, #39', async ({ stack, attach, note }) => {
  const item = await stack.item('T08 juice', '2000');
  await stack.stock(item.id, 20);
  const TIN = '100600570'; // synthetic buyer known to the simulator

  // A buyer with a TIN needs the 6-character purchase code: the CIS asks for it before calling the VSDC.
  const missing = await stack.sale(item.id, 1, 2000, { custTin: TIN, custName: 'SYNTHETIC BUYER LTD' });
  expect(missing.status).toBe(400);
  expect(JSON.stringify(missing.body)).toContain('purchaseCode');
  const badFormat = await stack.sale(item.id, 1, 2000, { custTin: TIN, custName: 'SYNTHETIC BUYER LTD', purchaseCode: '12AB' });
  expect(badFormat.body.error.code).toBe('PURCHASE_CODE_FORMAT');
  note('Without a purchase code, or with a malformed one, the CIS refuses locally (field purchaseCode).');

  // With the code the VSDC accepts, records the customer and purchase code, and the code cannot be used twice.
  const ok = await stack.sale(item.id, 1, 2000, { custTin: TIN, custName: 'SYNTHETIC BUYER LTD', custMobile: '0788000000', purchaseCode: 'XY9876' });
  expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  const sent = (await stack.simRequests('/trnsSales/saveSales')).at(-1)!;
  expect(sent.body).toMatchObject({ custTin: TIN, custNm: 'SYNTHETIC BUYER LTD', prcOrdCd: 'XY9876' });
  attach('request.json', sent.body);
  attach('receipt.txt', ok.body.receiptText);
  expect(ok.body.receiptText).toContain(TIN);
  expect(ok.body.receiptText).toContain('SYNTHETIC BUYER LTD');
  const reused = await stack.sale(item.id, 1, 2000, { custTin: TIN, custName: 'SYNTHETIC BUYER LTD', purchaseCode: 'XY9876' });
  expect(reused.status).toBeGreaterThanOrEqual(400);
  expect(JSON.stringify(reused.body)).toMatch(/883|already used/i);
  attach('response.json', { reusedCode: reused.body.error });
  note('The TIN, buyer name and purchase code are in the saveSales request and on the receipt; the same code again is refused by the VSDC (883).');

  // No TIN: the mobile number identifies the buyer.
  const walkIn = await stack.sale(item.id, 1, 2000, { custMobile: '0788111222' });
  expect(walkIn.status).toBe(201);
  expect((await stack.simRequests('/trnsSales/saveSales')).at(-1)!.body.receipt).toMatchObject({ custMblNo: '0788111222' });
  expect(await prisma.salesInvoice.count({ where: { deviceId: stack.deviceId, status: 'APPROVED' } })).toBe(2);
});
