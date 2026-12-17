import { computeLine, computeTotals } from '@cmsr/tax-engine';
import type { ReceiptInput } from '@cmsr/receipt-renderer';
import { describe, expect, it } from 'vitest';
import { decodePng, logoRaster } from '../../lib/printer/logoRaster.js';
import { invoiceAssets } from './invoiceAssets.js';
import { invoiceTextBlocks, renderInvoicePdf } from './invoicePdf.js';
import { receiptAddress } from './sales.service.js';

/** What the PDF a customer receives says on each receipt label (RRA #10–#12, #55; CIS §11). */
const RATES = { A: '0', B: '18', C: '0', D: '0' };
const FORMATS = ['A4', 'MM80'] as const;

function input(label: ReceiptInput['label']): ReceiptInput {
  const line = computeLine({ qty: '2', unitPrice: '1000', taxTyCd: 'B' }, RATES);
  const totals = computeTotals([line], RATES);
  return {
    label,
    company: { tradeName: 'PDF Shop', legalName: 'PDF Shop Ltd', address: ['KN 1 St', 'Kigali', 'Rwanda'], tin: '999945560' },
    branch: {},
    refOriginalSdcReceiptNo: '1/1 NS',
    lines: [{ name: 'Bread', unitPrice: '1000', qty: '2', total: line.totalAmt, supplyAmt: line.supplyAmt, taxLabel: 'B' }],
    totals,
    activeRates: [{ code: 'B', name: '18%', rate: '18' }],
    payments: [{ label: 'CASH', amount: totals.totAmt }],
    sdc: { date: new Date('2026-12-16T08:00:00Z'), sdcId: 'SDC001000001', rcptNo: 2, totRcptNo: 5, internalData: 'ABCDEFGH', signature: 'IJKLMNOP', qr: 'qr' },
    cis: { receiptNo: 7, date: new Date('2026-12-16T08:00:05Z'), mrc: 'WIS00000001', version: 'ERP-CMSR 1.0.0' },
    width: 48,
  };
}

const WARNING = /THIS IS NOT AN ?(OFFICIAL)? ?(RECEIPT)?/;

describe('invoice PDF markings', () => {
  it.each(['CS', 'CR', 'TS', 'TR', 'PS'] as const)('%s puts the warning under the items on both sizes', (label) => {
    for (const format of FORMATS) {
      const blocks = invoiceTextBlocks(input(label), format);
      const warning = blocks.findIndex((text) => WARNING.test(text));
      expect(warning, format).toBeGreaterThan(blocks.indexOf('Bread'));
      expect(warning, format).toBeLessThan(blocks.indexOf('SDC INFORMATION'));
    }
  });

  it('prints the tax letter once when RRA names tax A "A-EX"', () => {
    const data = { ...input('NS'), activeRates: [{ code: 'A', name: 'A-EX', rate: '0' }, { code: 'B', name: 'B-18.00%', rate: '18' }] };
    expect(invoiceTextBlocks(data, 'A4')).toContain('Total B-18.00%');
    const exempt = { ...data, lines: [{ ...data.lines[0]!, taxLabel: 'A-EX' }] };
    expect(invoiceTextBlocks(exempt, 'A4')).toContain('Total A-EX');
    expect(invoiceTextBlocks(exempt, 'MM80')).toContain('TOTAL A-EX');
  });

  it('words the totals as the approved samples do on each size', () => {
    const a4 = invoiceTextBlocks(input('NS'), 'A4');
    for (const label of ['INVOICE TO', 'Total', 'Total B-18.00%', 'Total Tax B', 'Total Tax', 'Items Number'])
      expect(a4).toContain(label);
    const mm80 = invoiceTextBlocks(input('NS'), 'MM80');
    for (const label of ['Client: ', 'TOTAL', 'TOTAL B-18.00%', 'TOTAL TAX B', 'TOTAL TAX', 'ITEMS NUMBER'])
      expect(mm80).toContain(label);
    expect(mm80).not.toContain('INVOICE TO');
  });

  it.each(['NS', 'NR'] as const)('%s, an official receipt, never prints it', (label) => {
    for (const format of FORMATS) expect(invoiceTextBlocks(input(label), format).join(' ')).not.toContain('NOT AN');
  });

  it('renders every label to a PDF in both formats', async () => {
    for (const label of ['NS', 'NR', 'CS', 'CR', 'TS', 'TR', 'PS'] as const) {
      for (const format of FORMATS) expect((await renderInvoicePdf(input(label), format)).subarray(0, 5).toString()).toBe('%PDF-');
    }
  });
});

describe('RRA logo for thermal printers', () => {
  it('turns the bundled logo into a raster with both paper and ink', async () => {
    const { rra } = await invoiceAssets();
    expect(decodePng(rra.png).pixels.length).toBeGreaterThan(0);
    const raster = logoRaster(rra.png);
    expect(raster).toMatchObject({ widthDots: 160, heightDots: 160 });
    expect(raster.data).toHaveLength(20 * 160);
    const ink = raster.data.reduce((sum, byte) => sum + byte.toString(2).split('1').length - 1, 0);
    expect(ink).toBeGreaterThan(1000);
    expect(ink).toBeLessThan(160 * 160 * 0.6);
  });
});

describe('receipt header and signature groups (RRA #33, CIS §7.24)', () => {
  const branch = { name: 'HQ', sector: 'Kimihurura', district: 'Gasabo', location: null };
  it('has two address lines even when the company saved only one', () => {
    const one = { addressLine1: 'KG 11 Ave', addressLine2: null, addressLine3: null };
    expect(receiptAddress(one, branch)).toEqual(['KG 11 Ave', 'Kimihurura, Gasabo', '']);
    expect(receiptAddress(one, { ...branch, sector: null, district: null })).toEqual(['KG 11 Ave', 'HQ', '']);
    expect(receiptAddress({ ...one, addressLine2: 'Kigali' }, branch)).toEqual(['KG 11 Ave', 'Kigali', '']);
  });

  it('prints internal data and signature in groups of four on both invoice formats', () => {
    for (const format of FORMATS) {
      const text = invoiceTextBlocks(input('NS'), format).join(' ');
      expect(text).toContain('Internal Data:ABCD-EFGH');
      expect(text).toContain('Receipt Signature:IJKL-MNOP');
    }
  });
});
