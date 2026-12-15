import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** CMSR-75: monthly payroll. payroll.manage prepares runs and rates; payroll.approve approves (posts to the ledger) and pays. */
export const PAYROLL_READ_PERMISSIONS = [PERMISSIONS.PAYROLL_MANAGE, PERMISSIONS.PAYROLL_APPROVE] as const;
export const PAYROLL_WRITE_PERMISSIONS = [PERMISSIONS.PAYROLL_MANAGE] as const;
export const PAYROLL_APPROVE_PERMISSIONS = [PERMISSIONS.PAYROLL_APPROVE] as const;

export const PAYROLL_STATUSES = ['DRAFT', 'APPROVED', 'PAID'] as const;
export type PayrollStatusName = (typeof PAYROLL_STATUSES)[number];

/** Statutory rate codes. Their values live in the StatutoryRate table, never in code. */
export const RATE_CODES = ['PAYE_BANDS', 'RSSB_PENSION_EE', 'RSSB_PENSION_ER', 'RSSB_MATERNITY_EE', 'RSSB_MATERNITY_ER', 'CBHI'] as const;
export type RateCode = (typeof RATE_CODES)[number];
export const RATE_LABELS: Record<RateCode, string> = {
  PAYE_BANDS: 'PAYE income tax bands',
  RSSB_PENSION_EE: 'RSSB pension, employee',
  RSSB_PENSION_ER: 'RSSB pension, employer',
  RSSB_MATERNITY_EE: 'RSSB maternity, employee',
  RSSB_MATERNITY_ER: 'RSSB maternity, employer',
  CBHI: 'Community health insurance (CBHI)',
};
export const PAYSLIP_LINE_LABELS: Record<string, string> = {
  PAYE: 'PAYE',
  RSSB_PENSION_EE: 'RSSB pension',
  RSSB_MATERNITY_EE: 'RSSB maternity',
  CBHI: 'CBHI',
  OTHER: 'Other deductions',
  RSSB_PENSION_ER: 'RSSB pension (employer)',
  RSSB_MATERNITY_ER: 'RSSB maternity (employer)',
};

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd');
const rate = z.number().min(0).max(1);
export const payeBandsValueSchema = z.object({
  /** True: pension and maternity paid by the employee are taken off before the bands are applied. */
  deductContributions: z.boolean(),
  /** Ascending; the last band has upTo null (no limit). Rates are fractions: 0.2 = 20%. */
  bands: z.array(z.object({ upTo: z.number().positive().nullable(), rate })).min(1).max(12),
});
export const rateOnlyValueSchema = z.object({ rate });
export const cbhiValueSchema = z.object({ enabled: z.boolean(), rate });
export type PayeBandsValue = z.output<typeof payeBandsValueSchema>;

export const createRunSchema = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use yyyy-mm') });
export type CreateRunInput = z.output<typeof createRunSchema>;
const money = z.coerce.number().min(0).max(999_999_999_999.99);
export const updatePayslipSchema = z.object({
  allowances: money,
  overtime: money,
  otherDeduction: money,
  unpaidDays: z.coerce.number().min(0).max(31),
});
export type UpdatePayslipInput = z.output<typeof updatePayslipSchema>;
export const markPaidSchema = z.object({ bankAccountId: z.string().uuid().nullable().optional(), methodCd: z.enum(['01', '04', '05', '06', '07']).optional() });
export type MarkPaidInput = z.output<typeof markPaidSchema>;
export const saveRateSchema = z.object({ code: z.enum(RATE_CODES), validFrom: day, verified: z.boolean().optional(), value: z.unknown() });
export type SaveRateInput = z.output<typeof saveRateSchema>;

export type PayslipLineDto = { code: string; label: string; amount: string; base: string; rate: string | null };
export type PayslipDto = {
  id: string;
  runId: string;
  period: string;
  employeeId: string;
  employeeName: string;
  position: string;
  baseSalary: string;
  workingDays: number;
  unpaidDays: string;
  allowances: string;
  overtime: string;
  otherDeduction: string;
  gross: string;
  deductions: PayslipLineDto[];
  employerContributions: PayslipLineDto[];
  totalDeductions: string;
  netPay: string;
};
export type PayrollTotalsDto = { gross: string; deductions: Record<string, string>; totalDeductions: string; employer: Record<string, string>; totalEmployer: string; net: string };
export type PayrollRunDto = {
  id: string;
  period: string;
  status: PayrollStatusName;
  employees: number;
  totals: PayrollTotalsDto;
  createdAt: string;
  approvedAt: string | null;
  paidAt: string | null;
};
export type PayrollRunDetailDto = PayrollRunDto & { payslips: PayslipDto[]; ratesVerified: boolean };
export type StatutoryRateDto = { id: string; code: RateCode; label: string; value: unknown; validFrom: string; verified: boolean };
