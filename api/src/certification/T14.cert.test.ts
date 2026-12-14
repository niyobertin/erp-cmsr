import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T14', 'Approved invoices are locked', '#28', async ({ stack, attach, note }) => {
  const item = await stack.item('T14 juice', '1000');
  await stack.stock(item.id, 5);
  const sold = await stack.sale(item.id, 1, 1000);
  const id = sold.body.invoice.id as string;
  const refusals: Record<string, string> = {};
  const tryChange = async (what: string, run: Promise<unknown>) => {
    await expect(run, what).rejects.toThrow();
    refusals[what] = 'refused by the database';
  };
  await tryChange('invoice total', prisma.salesInvoice.update({ where: { id }, data: { totAmt: '1.00' } }));
  await tryChange('invoice customer', prisma.salesInvoice.update({ where: { id }, data: { custName: 'Someone else' } }));
  await tryChange('invoice line', prisma.salesInvoiceLine.updateMany({ where: { invoiceId: id }, data: { qty: '9' } }));
  await tryChange('invoice payment', prisma.invoicePayment.updateMany({ where: { invoiceId: id }, data: { amount: '1.00' } }));
  await tryChange('invoice delete', prisma.salesInvoice.delete({ where: { id } }));
  await tryChange('signature', prisma.invoiceSignature.updateMany({ where: { invoiceId: id }, data: { receiptSign: 'FORGED' } }));
  attach('response.json', refusals);
  // The one allowed movement after approval is the open balance of a credit sale (customer receipts), never the fiscal data.
  const stored = await prisma.salesInvoice.findUniqueOrThrow({ where: { id } });
  expect(stored.totAmt.toFixed(2)).toBe('1000.00');
  note('Total, customer, lines, payments, signature and deletion are all refused for an approved invoice (database triggers); corrections are refunds.');
});
