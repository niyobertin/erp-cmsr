import { computeLine, computeTotals } from '@cmsr/tax-engine';
import { describe, expect, it } from 'vitest';
import type { ReceiptInput } from '@cmsr/receipt-renderer';
import { invoiceTextBlocks } from './invoicePdf.js';

const RATES = { A: '0', B: '18', C: '0', D: '0' };

function wholesaleInput(overrides: Partial<ReceiptInput> = {}): ReceiptInput {
  const line = computeLine({ qty: '3', unitPrice: '10000', taxTyCd: 'B' }, RATES);
  const totals = computeTotals([line], RATES);
  return {
    label: 'NS',
    company: { tradeName: 'Wholesale Ltd', legalName: 'Wholesale Limited', address: ['KG 11 Ave', 'Kigali', 'Rwanda'], tin: '999945560', phone: '+250788000000', email: 'shop@example.test' },
    branch: {},
    client: { name: 'Big Buyer Ltd', tin: '107397100', mobile: '+250783021020' },
    wholesale: { purchaseCode: 'PC1234', dueDate: '2026-12-31', paymentTermDays: 30 },
    lines: [{ name: 'Sugar 50kg', itemCd: 'RW2NTU0000001', unitPrice: '10000', qty: '3', total: line.totalAmt, supplyAmt: line.supplyAmt, taxLabel: 'B' }],
    totals,
    activeRates: [
      { code: 'A', name: 'EX', rate: '0' },
      { code: 'B', name: '18%', rate: '18' },
    ],
    payments: [
      { label: 'CASH', amount: '10000' },
      { label: 'CREDIT', amount: '20000' },
    ],
    sdc: {
      date: new Date('2026-12-01T10:15:30Z'),
      sdcId: 'SDC010000005',
      rcptNo: 168,
      totRcptNo: 258,
      internalData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      signature: 'TQZMKL57AGBMSTPO',
      qr: 'https://example.test/qr',
    },
    cis: { receiptNo: 77, date: new Date('2026-12-01T10:15:20Z'), mrc: 'WIS01006230', version: 'ERP-CMSR 1.0.0' },
    width: 48,
    ...overrides,
  };
}

/** RRA #18: the A4 wholesale invoice carries every mandatory receipt field, plus the wholesale fields. */
describe('A4 wholesale invoice text (CMSR-55, RRA #18)', () => {
  const text = invoiceTextBlocks(wholesaleInput(), 'A4').join('\n');

  it.each([
    ['company name', 'Wholesale Ltd'],
    ['company TIN', '999945560'],
    ['company address', 'KG 11 Ave'],
    ['invoice number', 'INVOICE NO : 77'],
    ['receipt label and number', '168/258 NS'],
    ['item with tax letter', 'Sugar 50kg'],
    ['SDC id', 'SDC010000005'],
    ['internal data', 'GZGG-IZLY-TJSS-D7YL-YLGI-IG6F-CY'],
    ['receipt signature', 'TQZM-KL57-AGBM-STPO'],
    ['MRC', 'WIS01006230'],
    ['CIS version', 'ERP-CMSR 1.0.0'],
    ['buyer TIN', '107397100'],
    ['buyer name', 'Big Buyer Ltd'],
    ['purchase code', 'PC1234'],
    ['due date', 'Due date : 2026-12-31'],
    ['payment terms', 'Terms : 30 days'],
    ['credit payment', 'CREDIT'],
  ])('shows the %s', (_name, expected) => {
    expect(text).toContain(expected);
  });

  it('keeps a normal invoice free of the wholesale lines', () => {
    const plain = invoiceTextBlocks(wholesaleInput({ wholesale: undefined }), 'A4').join('\n');
    expect(plain).not.toContain('Due date');
    expect(plain).not.toContain('Terms :');
    expect(plain).not.toContain('Code  :');
    expect(plain).toContain('INVOICE NO : 77');
  });
});
