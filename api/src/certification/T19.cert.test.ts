import { expect } from 'vitest';
import { prisma } from '../lib/prisma.js';
import { cert } from './support.js';

cert('T19', 'Electronic journal: same text as the receipt, hash chained, append-only', '#44', async ({ stack, attach, note }) => {
  const item = await stack.item('T19 juice', '1000');
  await stack.stock(item.id, 10);
  const a = await stack.sale(item.id, 1, 1000);
  const b = await stack.sale(item.id, 2, 2000);
  const nr = await stack.send(`/api/v1/sales/invoices/${b.body.invoice.id}/refund`, { lines: [{ lineId: item.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1000 }] });
  // Written with the receipt, with the exact printed text.
  for (const sale of [a, b, nr]) {
    expect(await stack.journal(sale.body.invoice.id), sale.body.invoice.label).toBe(sale.body.receiptText);
  }
  const rows = await prisma.electronicJournal.findMany({ where: { deviceId: stack.deviceId }, orderBy: { id: 'asc' } });
  expect(rows.map((row) => row.label)).toEqual(['NS', 'NS', 'NR']);
  attach('journal.json', rows.map((row) => ({ id: row.id.toString(), label: row.label, prevHash: row.prevHash, hash: row.hash })));
  note('Three receipts → three journal rows holding exactly the printed text, each with the previous row\'s hash.');

  const verify = await stack.call('get', `/api/v1/audit/journal/verify?deviceId=${stack.deviceId}`);
  expect(verify.status).toBe(200);
  expect(verify.body).toMatchObject({ ok: true, checked: 3 });
  attach('response.json', verify.body);
  // Append-only: no edit, no delete, no gap.
  await expect(prisma.electronicJournal.update({ where: { id: rows[1]!.id }, data: { text: 'edited' } })).rejects.toThrow();
  await expect(prisma.electronicJournal.delete({ where: { id: rows[1]!.id } })).rejects.toThrow();
  note('The chain verifies (3 entries, ok); editing or deleting a row is refused by the database.');
});
