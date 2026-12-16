import type { XZReportData } from '@cmsr/shared';
import { describe, expect, it } from 'vitest';
import { renderXzPdf, xzHeader, xzRows } from './rraPdf.js';

const data: XZReportData = {
  tradeName: 'PDF SHOP', tin: '999945560', reportType: 'Z', reportNo: 3, generatedAt: '2026-12-16T18:00:00.000Z', periodFrom: '2026-12-15T18:00:00.000Z', periodTo: '2026-12-16T18:00:00.000Z',
  cisDesignation: 'ERP-CMSR 1.0.0', mrc: 'WIS00000001', nsTotal: '3540.00', nsTotalByGroup: { A: '0.00', B: '3540.00', C: '0.00', D: '0.00' }, nsCount: 2, nrTotal: '1180.00', nrCount: 1,
  taxableByRate: ['A', 'B', 'C', 'D'].map((code) => ({ label: `${code} 0%`, sales: code === 'B' ? '3540.00' : '0.00', refunds: '0.00' })),
  taxByRate: ['A', 'B', 'C', 'D'].map((code) => ({ label: `${code} 0%`, sales: code === 'B' ? '540.00' : '0.00', refunds: '0.00' })),
  openingDeposit: '0.00', itemsSold: '3', copies: { count: 1, amount: '1180.00' }, training: { count: 2, amount: '2360.00' }, proforma: { count: 1, amount: '590.00' },
  paymentsByMethod: [{ methodCd: '01', sales: '3540.00', refunds: '1180.00' }], taxByMethod: [], copiesBy: { CS: 1, CR: 0 }, trainingBy: { TS: 1, TR: 1 },
  discounts: '0.00', otherReductions: '0.00', incompleteSales: 0,
};

describe('X and Z report PDF (CIS §18–19, RRA #20)', () => {
  it('names the CIS, MRC, report and number', () => {
    expect(Object.fromEntries(xzHeader(data, '2026-12-16'))).toMatchObject({ 'CIS:': 'ERP-CMSR 1.0.0', 'MRC:': 'WIS00000001', 'Report:': 'Z daily report #3' });
    expect(Object.fromEntries(xzHeader({ ...data, reportType: 'X', reportNo: undefined }, '2026-12-16'))['Report:']).toBe('X daily report');
  });

  it('gives taxable and tax amounts per tax rate, and the amounts of copies, training and proforma', () => {
    const rows = new Map(xzRows(data, new Map([['01', 'CASH']])).map((row) => [row.label, row]));
    expect(rows.get('Taxable Amounts')!.nested!.rows).toContainEqual(['B 0%', '3,540 RWF', '0 RWF']);
    expect(rows.get('Tax Amounts')!.nested!.rows).toContainEqual(['B 0%', '540.00 RWF', '0.00 RWF']);
    expect(rows.get('Number of Receipt Copies (CS/CR) and amount')!.value).toBe('CS : 1 | CR : 0 — 1,180 RWF');
    expect(rows.get('Number of Receipts in Training Mode (TS/TR) and amount')!.value).toBe('TS : 1 | TR : 1 — 2,360 RWF');
    expect(rows.get('Number of Advance Receipts in Proforma Mode (PS) and amount')!.value).toBe('1 — 590 RWF');
  });

  it('renders', async () => {
    const pdf = await renderXzPdf({ data, methodNames: new Map(), generatedAt: new Date() });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
