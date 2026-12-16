import { expect } from 'vitest';
import { cert } from './support.js';

const lines = (text: string) => text.split('\n');

cert('T18', 'Receipt layouts for every label and the A4 / roll formats', '#17, #18, #32-#36, #46, #48, #49, #52, #19, #21', async ({ stack, attach, note }) => {
  const juice = await stack.item('T18 juice', '1180', 'B'); // taxed 18 %
  const bread = await stack.item('T18 bread', '500', 'A'); // exempt
  await stack.stock(juice.id, 20);
  await stack.stock(bread.id, 20);
  const ns = await stack.send('/api/v1/sales/invoices', { lines: [{ itemId: juice.id, qty: '2' }], payments: [{ methodCd: '01', amount: '2360' }], custMobile: '0788123456' });
  expect(ns.status, JSON.stringify(ns.body)).toBe(201);
  const text = ns.body.receiptText as string;
  attach('receipt.txt', text);

  // Block order: RRA logo → header (name, address 3 lines, TIN first) → items → totals per tax label → payments → ITEMS NUMBER
  // → SDC information (before the last block) → CIS block (number, date/time to the second, MRC, version).
  expect(text.indexOf('[RRA LOGO]')).toBeGreaterThanOrEqual(0);
  expect(text.indexOf('[RRA LOGO]')).toBeLessThan(text.indexOf('TIN:'));
  expect(text.indexOf('TIN:')).toBeLessThan(text.indexOf('TOTAL'));
  expect(text.indexOf('SDC INFORMATION')).toBeGreaterThan(text.indexOf('ITEMS NUMBER'));
  expect(text.indexOf('SDC INFORMATION')).toBeLessThan(text.indexOf('CIS VERSION'));
  const header = lines(text).slice(0, lines(text).findIndex((l) => l.includes('TIN:')) + 1).filter((l) => l.trim() && !l.includes('[RRA LOGO]'));
  expect(header.length).toBeGreaterThanOrEqual(3); // name + address + TIN
  expect(text).toMatch(/Date: \d{2}\/\d{2}\/\d{4}\s+Time: \d{2}:\d{2}:\d{2}/);
  expect(text).toMatch(/RECEIPT NUMBER:\s+1\/1 NS/);
  expect(text).toMatch(/CIS VERSION:\s+ERP-CMSR \d+\.\d+\.\d+/);
  expect(text).toMatch(/ITEMS NUMBER\s+1/);
  expect(text).toContain('[QR]');
  // Tax labels: B (rate > 0) prints always; 0 % labels A, C, D only when an item uses them.
  expect(text).toMatch(/TOTAL B-18\.00%/);
  expect(text).not.toMatch(/TOTAL A-|TOTAL C-|TOTAL D-/);
  const mixed = await stack.send('/api/v1/sales/invoices', { lines: [{ itemId: bread.id, qty: '1' }], payments: [{ methodCd: '01', amount: '500' }] });
  expect(mixed.body.receiptText).toMatch(/TOTAL A-/);
  expect(mixed.body.receiptText).toMatch(/TOTAL B-18\.00%\s+0\.00/); // B still printed although no item uses it
  attach('receipt-A-only.txt', mixed.body.receiptText);
  note('Layout checked block by block for NS; label B prints on every receipt, A only when an item uses it.');

  // Widths: every line fits an 80 mm roll (48 characters), and a 58 mm roll is 40.
  for (const row of lines(text)) expect(row.length, row).toBeLessThanOrEqual(48);

  // The other labels: NR, CS, TS, PS keep the same structure plus their banners.
  const nr = await stack.send(`/api/v1/sales/invoices/${ns.body.invoice.id}/refund`, { lines: [{ lineId: juice.id, qty: 1 }], refundReasonCd: '01', justification: 'Returned', recipientName: 'Buyer', payments: [{ methodCd: '01', amount: 1180 }] });
  const cs = await stack.send(`/api/v1/sales/invoices/${ns.body.invoice.id}/copy`, {});
  const ts = await stack.send('/api/v1/training/sales/invoices', { lines: [{ itemId: juice.id, qty: '1' }], payments: [{ methodCd: '01', amount: '1180' }] });
  const ps = await stack.send('/api/v1/proformas', { lines: [{ itemId: juice.id, qty: '1' }], validUntil: '2030-01-01' });
  const banners: [string, { body: { receiptText: string } }, string[]][] = [['NR', nr, ['REFUND', 'REF. NORMAL RECEIPT#']], ['CS', cs, ['COPY']], ['TS', ts, ['TRAINING MODE']], ['PS', ps, ['PROFORMA']]];
  for (const [label, response, expected] of banners) {
    for (const word of expected) expect(response.body.receiptText, `${label} ${word}`).toContain(word);
    if (label !== 'NR') expect(response.body.receiptText).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    attach(`receipt-${label}.txt`, response.body.receiptText);
  }
  // A4 invoice and 80 mm roll PDFs: the original NS can be downloaded once, so the 80 mm one is its copy (CS).
  for (const [format, invoiceId] of [['A4', ns.body.invoice.id], ['MM80', cs.body.invoice.id]] as const) {
    const pdf = await stack.call('get', `/api/v1/sales/invoices/${invoiceId}/receipt.pdf?format=${format}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    attach(`receipt-${format}.pdf.size`, String((pdf.body as Buffer).length));
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { evidenceRoot } = await import('./support.js');
    fs.writeFileSync(path.join(evidenceRoot(), 'T18', `receipt-${format}.pdf`), pdf.body as Buffer);
  }
  note('NS, NR, CS, TS and PS render with their banners; A4 and 80 mm PDFs generate. A real printer and paper review is a manual check (docs/certification/manual-checks.md).');
});
