import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { reconcileUnansweredReceipts } from '../modules/sales/sales.service.js';
import { cert } from './support.js';

cert('T07', 'Normal sale NS: VSDC refusal, no answer and recovery', '#16, #14', async ({ stack, attach, note }) => {
  const item = await stack.item('T07 juice', '1180');
  await stack.stock(item.id, 20);

  // A refusal fails the receipt: nothing is printed, journaled or posted to stock.
  await stack.sim().post('/__sim/scenarios').send({ path: '/trnsSales/saveSales', mode: 'result', resultCd: '922' }).expect(201);
  const refused = await stack.sale(item.id, 1, 1180);
  expect(refused.status).toBeGreaterThanOrEqual(400);
  expect(refused.status).toBeLessThan(500);
  expect(refused.body.receiptText).toBeUndefined();
  const failed = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: refused.body.error.details.invoiceId } });
  expect(failed).toMatchObject({ status: 'FAILED', rraResultCd: '922' });
  expect(await prisma.electronicJournal.count({ where: { invoiceId: failed.id } })).toBe(0);
  expect(await prisma.stockMovement.count({ where: { sourceType: 'SALE', sourceId: failed.id } })).toBe(0);
  attach('refusal.json', { httpStatus: refused.status, error: refused.body.error });
  note('Result code 922: the invoice is FAILED, no receipt text was returned, nothing in the journal and no stock movement.');

  // The VSDC signs but the answer is lost: the same number and signature are recovered, counted once.
  await stack.sim().post('/__sim/scenarios').send({ path: '/trnsSales/saveSales', mode: 'lose-response' }).expect(201);
  const lost = await stack.sale(item.id, 1, 1180);
  expect(lost.status).toBe(503);
  expect(lost.body.error.code).toBe('VSDC_NO_ANSWER');
  expect((await stack.simState()).totalReceipts).toBe(1);
  await stack.sale(item.id, 1, 1180).then((r) => expect(r.status).toBe(409)); // the till cannot resell while one is unanswered
  expect(await reconcileUnansweredReceipts()).toMatchObject({ finished: 1, failed: 0 });
  const recovered = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: lost.body.error.details.invoiceId }, include: { signature: true } });
  expect(recovered.status).toBe('APPROVED');
  expect(recovered.signature).toMatchObject({ rcptNo: 1, totRcptNo: 1, label: 'NS' });
  expect((await stack.simState()).totalReceipts).toBe(1);
  attach('response.json', recovered.vsdcResponse);
  note('The response was lost after the VSDC signed: the CIS re-sent the stored request, got the same signature (1/1 NS) and the VSDC counted the receipt once.');
  const next = await stack.sale(item.id, 1, 1180);
  expect(next.status).toBe(201);
  expect(next.body.receiptText).toContain('2/2 NS');
});
