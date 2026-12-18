import PDFDocument from 'pdfkit';
import { PAYSLIP_LINE_LABELS, type PayslipDto } from '@cmsr/shared';
import type { ExportTable } from '../reports/tableExport.js';
import type { PayrollRunDetailDto } from '@cmsr/shared';

const money = (value: string) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Company = { tradeName: string; tin: string | null };

function drawPayslip(doc: PDFKit.PDFDocument, slip: PayslipDto, company: Company, draft: boolean) {
  const left = 50;
  const right = doc.page.width - 50;
  const row = (label: string, value: string, y: number, bold = false) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#000000').text(label, left, y, { width: right - left - 120 });
    doc.text(value, right - 120, y, { width: 120, align: 'right' });
  };
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#904A2A').text('PAYSLIP', left, 50);
  doc.font('Helvetica').fontSize(10).fillColor('#444444').text(`${company.tradeName} · TIN ${company.tin ?? '—'}`, left, 72).text(`Pay period: ${slip.period}`, left, 86);
  if (draft) doc.font('Helvetica-Bold').fontSize(10).fillColor('#B91C1C').text('DRAFT: not approved yet', right - 160, 50, { width: 160, align: 'right' });
  doc.fillColor('#000000').font('Helvetica-Bold').fontSize(12).text(slip.employeeName, left, 120).font('Helvetica').fontSize(10).fillColor('#444444').text(slip.position, left, 136);
  let y = 170;
  doc.rect(left, y - 4, right - left, 18).fill('#EB6B2A');
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text('Earnings', left + 6, y, { width: 200 }).text('RWF', right - 126, y, { width: 120, align: 'right' });
  y += 24;
  row('Base salary', money(slip.baseSalary), y); y += 16;
  if (Number(slip.unpaidDays) > 0) { row(`Unpaid leave (${slip.unpaidDays} of ${slip.workingDays} working days)`, `-${money(String(Number(slip.baseSalary) - Number(slip.gross) + Number(slip.allowances) + Number(slip.overtime)))}`, y); y += 16; }
  if (Number(slip.allowances) > 0) { row('Allowances', money(slip.allowances), y); y += 16; }
  if (Number(slip.overtime) > 0) { row('Overtime', money(slip.overtime), y); y += 16; }
  row('Gross pay', money(slip.gross), y, true); y += 30;
  doc.rect(left, y - 4, right - left, 18).fill('#EB6B2A');
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text('Deductions', left + 6, y, { width: 200 }).text('RWF', right - 126, y, { width: 120, align: 'right' });
  y += 24;
  for (const line of slip.deductions) { row(line.rate ? `${line.label} (${(Number(line.rate) * 100).toFixed(2).replace(/\.?0+$/, '')}%)` : line.label, money(line.amount), y); y += 16; }
  row('Total deductions', money(slip.totalDeductions), y, true); y += 30;
  doc.rect(left, y - 4, right - left, 22).fill('#F2F2F2');
  row('NET PAY', money(slip.netPay), y + 1, true); y += 40;
  doc.font('Helvetica').fontSize(9).fillColor('#444444').text('Employer contributions (not deducted from your pay)', left, y); y += 14;
  for (const line of slip.employerContributions) { row(line.label, money(line.amount), y); y += 14; }
  doc.fillColor('#888888').fontSize(8).text(`Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, left, doc.page.height - 60, { width: right - left, align: 'center' });
}

/** One page per payslip. */
export function renderPayslips(slips: PayslipDto[], company: Company, draft: boolean): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Payslips ${slips[0]?.period ?? ''}` } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    slips.forEach((slip, i) => {
      if (i > 0) doc.addPage();
      drawPayslip(doc, slip, company, draft);
    });
    doc.end();
  });
}

/** The statutory summary of a run, one row per employee, for the PAYE and RSSB declarations. */
export function summaryTable(run: PayrollRunDetailDto): ExportTable {
  const codes = ['PAYE', 'RSSB_PENSION_EE', 'RSSB_MATERNITY_EE', 'CBHI', 'OTHER'];
  const erCodes = ['RSSB_PENSION_ER', 'RSSB_MATERNITY_ER'];
  const columns = [
    { key: 'employee', label: 'Employee', align: 'left' },
    { key: 'gross', label: 'Gross pay', align: 'right' },
    ...codes.map((c) => ({ key: c, label: PAYSLIP_LINE_LABELS[c] ?? c, align: 'right' })),
    ...erCodes.map((c) => ({ key: c, label: PAYSLIP_LINE_LABELS[c] ?? c, align: 'right' })),
    { key: 'net', label: 'Net pay', align: 'right' },
  ];
  const amount = (slip: PayslipDto, code: string) => [...slip.deductions, ...slip.employerContributions].find((l) => l.code === code)?.amount ?? '0.00';
  return {
    title: `Payroll summary ${run.period}`,
    columns: columns as ExportTable['columns'],
    rows: run.payslips.map((s) => ({ employee: s.employeeName, gross: s.gross, ...Object.fromEntries([...codes, ...erCodes].map((c) => [c, amount(s, c)])), net: s.netPay })),
    totals: { gross: run.totals.gross, ...Object.fromEntries(codes.map((c) => [c, run.totals.deductions[c] ?? '0.00'])), ...Object.fromEntries(erCodes.map((c) => [c, run.totals.employer[c] ?? '0.00'])), net: run.totals.net },
  };
}
