import { Decimal, type PayeBandsValue } from '@cmsr/shared';

/**
 * Pure payslip arithmetic (CMSR-75). Every rate and band comes in as data (StatutoryRate rows); nothing statutory is a
 * constant here. All amounts are decimal.js, rounded half-up to 2 places line by line, so the payslip adds up exactly.
 */
export type Rates = {
  paye: PayeBandsValue;
  pensionEe: number;
  pensionEr: number;
  maternityEe: number;
  maternityEr: number;
  cbhi: { enabled: boolean; rate: number };
};
export type PayslipInput = { baseSalary: Decimal.Value; workingDays: number; unpaidDays: Decimal.Value; allowances: Decimal.Value; overtime: Decimal.Value; otherDeduction: Decimal.Value };
export type CalcLine = { code: string; amount: Decimal; base: Decimal; rate: number | null };
export type PayslipResult = { gross: Decimal; deductions: CalcLine[]; employer: CalcLine[]; totalDeductions: Decimal; netPay: Decimal };

const r2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/** Income tax over the bands: each slice of income is taxed at the rate of the band it falls in. */
export function payeOf(taxable: Decimal, bands: PayeBandsValue['bands']): Decimal {
  let tax = new Decimal(0);
  let lower = new Decimal(0);
  for (const band of bands) {
    if (taxable.lte(lower)) break;
    const upper = band.upTo === null ? taxable : Decimal.min(taxable, band.upTo);
    tax = tax.plus(upper.minus(lower).times(band.rate));
    if (band.upTo === null) break;
    lower = new Decimal(band.upTo);
  }
  return r2(tax);
}

export function calculatePayslip(input: PayslipInput, rates: Rates): PayslipResult {
  const base = new Decimal(input.baseSalary);
  const unpaid = input.workingDays > 0 ? r2(base.div(input.workingDays).times(input.unpaidDays)) : new Decimal(0);
  const gross = r2(base.minus(unpaid).plus(input.allowances).plus(input.overtime));
  const pensionEe = r2(gross.times(rates.pensionEe));
  const maternityEe = r2(gross.times(rates.maternityEe));
  const taxable = Decimal.max(0, rates.paye.deductContributions ? gross.minus(pensionEe).minus(maternityEe) : gross);
  const paye = payeOf(taxable, rates.paye.bands);
  const cbhiBase = Decimal.max(0, gross.minus(paye).minus(pensionEe).minus(maternityEe));
  const cbhi = rates.cbhi.enabled ? r2(cbhiBase.times(rates.cbhi.rate)) : new Decimal(0);
  const other = r2(input.otherDeduction);

  const deductions: CalcLine[] = [
    { code: 'PAYE', amount: paye, base: taxable, rate: null },
    { code: 'RSSB_PENSION_EE', amount: pensionEe, base: gross, rate: rates.pensionEe },
    { code: 'RSSB_MATERNITY_EE', amount: maternityEe, base: gross, rate: rates.maternityEe },
    ...(rates.cbhi.enabled ? [{ code: 'CBHI', amount: cbhi, base: cbhiBase, rate: rates.cbhi.rate }] : []),
    ...(other.gt(0) ? [{ code: 'OTHER', amount: other, base: other, rate: null }] : []),
  ];
  const employer: CalcLine[] = [
    { code: 'RSSB_PENSION_ER', amount: r2(gross.times(rates.pensionEr)), base: gross, rate: rates.pensionEr },
    { code: 'RSSB_MATERNITY_ER', amount: r2(gross.times(rates.maternityEr)), base: gross, rate: rates.maternityEr },
  ];
  const totalDeductions = deductions.reduce((sum, line) => sum.plus(line.amount), new Decimal(0));
  return { gross, deductions, employer, totalDeductions, netPay: gross.minus(totalDeductions) };
}
