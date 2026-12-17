import { computeLine, computeTotals } from '@cmsr/tax-engine';
import { describe, expect, it } from 'vitest';
import { money2, renderInvoiceHtml } from './invoice-template.js';
import type { ReceiptInput } from './receipt.js';
import type { ReceiptLabel } from './sdc-format.js';

const RATES = { A: '0', B: '18', C: '0', D: '0' };

function input(label: ReceiptLabel, overrides: Partial<ReceiptInput> = {}): ReceiptInput {
  const line = computeLine({ qty: '2', unitPrice: '1000', taxTyCd: 'B' }, RATES);
  const totals = computeTotals([line], RATES);
  return {
    label,
    company: {
      tradeName: 'Template Shop Ltd',
      legalName: 'Template Shop Limited',
      address: ['KG 11 Ave', 'Kigali', 'Rwanda'],
      tin: '999945560',
      phone: '+250788000000',
      email: 'shop@example.test',
    },
    branch: {},
    client: { name: 'Test customer new', tin: '107397100', mobile: '+25078302102' },
    lines: [
      {
        name: 'Plain Bread',
        itemCd: 'RW2NTU0000001',
        unitPrice: '1000',
        qty: '2',
        total: line.totalAmt,
        supplyAmt: line.supplyAmt,
        taxLabel: 'B',
      },
    ],
    totals,
    activeRates: [
      { code: 'A', name: 'EX', rate: '0' },
      { code: 'B', name: '18%', rate: '18' },
    ],
    payments: [{ label: 'CASH', amount: totals.totAmt }],
    sdc: {
      date: new Date('2026-11-28T11:15:00+02:00'),
      sdcId: 'SDC010000005',
      rcptNo: 348,
      totRcptNo: 412,
      internalData: 'GZGGIZLYTJSSD7YLYLGIIG6FCY',
      signature: 'TQZMKL57AGBMSTPO',
      qr: '28112026#111500#SDC010000005#348/412 NS#GZGGIZLYTJSSD7YLYLGIIG6FCY#TQZMKL57AGBMSTPO',
    },
    cis: {
      receiptNo: 348,
      date: new Date('2026-11-28T11:16:00+02:00'),
      mrc: 'WIS01006230',
      version: 'ERP-CMSR 1.0.0',
    },
    width: 48,
    ...overrides,
  };
}

const LOGO = 'data:image/png;base64,AAAA';
const RRA = 'data:image/png;base64,BBBB';

describe('A4 / 80 mm invoice templates (CMSR-61)', () => {
  it('renders the A4 layout entirely from the invoice, with the two logos and the QR', async () => {
    const html = await renderInvoiceHtml(input('NS'), {
      format: 'A4',
      defaultCompanyLogo: LOGO,
      rraLogo: RRA,
    });
    expect(html).toContain('@page{size:A4');
    expect(html).toContain('Template Shop Ltd');
    expect(html).toContain('KG 11 Ave');
    expect(html).toContain('TEL: +250788000000');
    expect(html).toContain('EMAIL: shop@example.test');
    expect(html).toContain('TIN: 999945560');
    expect(html).toContain('INVOICE TO');
    expect(html).toContain('Test customer new');
    expect(html).toContain('107397100');
    expect(html).toContain('RW2NTU0000001');
    expect(html).toContain('Total B-18.00%');
    expect(html).toContain('Total Tax B');
    expect(html).toContain('CASH');
    expect(html).toContain('SDC INFORMATION');
    expect(html).toContain('348/412 NS');
    expect(html).toContain('TQZM-KL57-AGBM-STPO');
    expect(html).toContain('WIS01006230');
    expect(html).toContain('ERP-CMSR 1.0.0 Powered by RRA VSDC EBM 2.1.');
    expect(html).toContain(`src="${LOGO}"`);
    expect(html).toContain(`src="${RRA}"`);
    expect(html).toContain('data:image/png;base64'); // QR data URL
  });

  it('renders the 80 mm layout and prints refund amounts negative', async () => {
    const html = await renderInvoiceHtml(input('NR', { refOriginalSdcReceiptNo: '348/412 NS' }), {
      format: 'MM80',
      rraLogo: RRA,
    });
    expect(html).toContain('@page{size:80mm');
    expect(html).toContain('REFUND');
    expect(html).toContain('REF. NORMAL RECEIPT#: 348/412 NS');
    expect(html).toContain('REFUND IS APPROVED ONLY FOR ORIGINAL SALES RECEIPT');
    expect(html).toContain('-2,000.00');
    expect(html).toContain('ITEMS NUMBER');
  });

  it('never shows a QR or a signature on proforma and training labels', async () => {
    for (const label of ['PS', 'TS'] as const) {
      const html = await renderInvoiceHtml(input(label), { format: 'MM80', rraLogo: RRA });
      expect(html).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
      expect(html).not.toContain('Receipt Signature');
      expect(html).not.toContain('Internal Data');
      expect(html).not.toContain('alt="QR"');
    }
  });

  it('marks an A4 copy as the approved sample does: title and warning, no watermark', async () => {
    const html = await renderInvoiceHtml(input('CS'), { format: 'A4', rraLogo: RRA });
    expect(html).not.toContain('data-watermark');
    expect(html.indexOf('THIS IS NOT AN OFFICIAL RECEIPT')).toBeLessThan(html.indexOf('SDC INFORMATION'));
    expect(html).toContain('COPY');
    expect(html).toContain('THIS IS NOT AN OFFICIAL RECEIPT');
    expect(html).toContain('Receipt Signature:');
  });

  it('uses the company logo when the company has one, otherwise the bundled template logo', async () => {
    const own = await renderInvoiceHtml(
      input('NS', { company: { ...input('NS').company, logoUrl: 'data:image/png;base64,OWN' } }),
      {
        format: 'A4',
        defaultCompanyLogo: LOGO,
        rraLogo: RRA,
      },
    );
    expect(own).toContain('src="data:image/png;base64,OWN"');
    expect(own).not.toContain(`src="${LOGO}"`);

    const fallback = await renderInvoiceHtml(input('NS'), {
      format: 'A4',
      defaultCompanyLogo: LOGO,
      rraLogo: RRA,
    });
    expect(fallback).toContain(`src="${LOGO}"`);
  });

  it('formats money with thousands separators and two decimals', () => {
    expect(money2('1234567.5')).toBe('1,234,567.50');
    expect(money2('-0.001')).toBe('0.00');
    expect(money2('2360', true)).toBe('-2,360.00');
  });
});
