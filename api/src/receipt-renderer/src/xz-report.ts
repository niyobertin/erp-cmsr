/**
 * X and Z report text (CMSR-76, CIS 18–20): the same fixed-width layout is printed and kept in the electronic
 * journal, so for the same data the text never changes. Amounts arrive as RWF strings.
 */
import type { XZReportData } from '@cmsr/shared';
import { centerLine, pairLines } from './receipt.js';

const group = (value: string): string => {
  const negative = value.startsWith('-');
  const [whole = '0', fraction] = value.replace('-', '').split('.');
  return `${negative ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction ? `.${fraction}` : ''}`;
};
const stamp = (iso: string): string => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso));

export function renderXzReport(data: XZReportData, width: 40 | 48): string {
  const out: string[] = [];
  const rule = '-'.repeat(width);
  const center = (text: string) => out.push(centerLine(text, width));
  const pair = (left: string, right: string) => out.push(...pairLines(left, right, width));
  const section = (title: string) => out.push(rule, title);

  center(data.tradeName);
  center(`TIN: ${data.tin}`);
  out.push(rule);
  center(data.reportType === 'Z' ? `Z REPORT${data.reportNo ? ` # ${data.reportNo}` : ''}` : 'X REPORT');
  pair('From', stamp(data.periodFrom));
  pair('To', stamp(data.periodTo));
  pair('Printed', stamp(data.generatedAt));

  section('NORMAL SALES (NS)');
  pair('Total', group(data.nsTotal));
  pair('Receipts', String(data.nsCount));
  for (const [label, amount] of Object.entries(data.nsTotalByGroup)) pair(`  Group ${label}`, group(amount));
  section('NORMAL REFUNDS (NR)');
  pair('Total', group(data.nrTotal));
  pair('Receipts', String(data.nrCount));

  section('TAXABLE AMOUNT BY RATE (sales / refunds)');
  for (const row of data.taxableByRate) pair(row.label, `${group(row.sales)} / ${group(row.refunds)}`);
  section('TAX AMOUNT BY RATE (sales / refunds)');
  for (const row of data.taxByRate) pair(row.label, `${group(row.sales)} / ${group(row.refunds)}`);

  section('OTHER');
  pair('Opening deposit', group(data.openingDeposit));
  pair('Items sold', data.itemsSold);
  pair('Discounts', group(data.discounts));
  pair('Other reductions', group(data.otherReductions));
  pair('Incomplete sales', String(data.incompleteSales));
  pair(`Copies (CS+CR) x${data.copies.count}`, group(data.copies.amount));
  pair(`Training (TS+TR) x${data.training.count}`, group(data.training.amount));
  pair(`Proforma (PS) x${data.proforma.count}`, group(data.proforma.amount));

  section('PAYMENTS BY METHOD (sales / refunds)');
  if (data.paymentsByMethod.length === 0) out.push('none');
  for (const row of data.paymentsByMethod) pair(row.methodName ?? `Method ${row.methodCd}`, `${group(row.sales)} / ${group(row.refunds)}`);

  out.push(rule);
  pair('CIS', data.cisDesignation);
  pair('MRC', data.mrc);
  return out.join('\n');
}
