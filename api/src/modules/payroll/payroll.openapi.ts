import {
  PAYROLL_APPROVE_PERMISSIONS,
  PAYROLL_READ_PERMISSIONS,
  PAYROLL_STATUSES,
  PAYROLL_WRITE_PERMISSIONS,
  RATE_CODES,
  createRunSchema,
  markPaidSchema,
  saveRateSchema,
  updatePayslipSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const idParams = z.object({ id: z.string().uuid() });
const money = z.string().openapi({ example: '450000.00' });
const line = z.object({ code: z.string(), label: z.string(), amount: money, base: money, rate: z.string().nullable() });
const payslip = registry.register(
  'Payslip',
  z.object({
    id: z.string().uuid(), runId: z.string().uuid(), period: z.string().openapi({ example: '2026-11' }), employeeId: z.string().uuid(), employeeName: z.string(), position: z.string(),
    baseSalary: money, workingDays: z.number().int(), unpaidDays: z.string(), allowances: money, overtime: money, otherDeduction: money, gross: money,
    deductions: z.array(line), employerContributions: z.array(line), totalDeductions: money, netPay: money,
  }),
);
const totals = z.object({ gross: money, deductions: z.record(money), totalDeductions: money, employer: z.record(money), totalEmployer: money, net: money });
const run = registry.register('PayrollRun', z.object({ id: z.string().uuid(), period: z.string(), status: z.enum(PAYROLL_STATUSES), employees: z.number().int(), totals, createdAt: z.string().datetime(), approvedAt: z.string().datetime().nullable(), paidAt: z.string().datetime().nullable() }));
const runDetail = registry.register('PayrollRunDetail', run.extend({ payslips: z.array(payslip), ratesVerified: z.boolean().openapi({ description: 'false while any statutory rate in force is still an unverified placeholder' }) }));
const rate = registry.register('StatutoryRate', z.object({ id: z.string().uuid(), code: z.enum(RATE_CODES), label: z.string(), value: z.unknown(), validFrom: z.string(), verified: z.boolean() }));
const file = (description: string) => ({ description });

const R = PAYROLL_READ_PERMISSIONS;
const W = PAYROLL_WRITE_PERMISSIONS;
const A = PAYROLL_APPROVE_PERMISSIONS;
documentRoute({ method: 'get', path: '/api/v1/payroll/runs', tag: 'Payroll', summary: 'List payroll runs', access: R, responses: { 200: { description: 'Runs, newest period first, with totals', schema: z.object({ data: z.array(run) }) } } });
documentRoute({ method: 'post', path: '/api/v1/payroll/runs', tag: 'Payroll', summary: 'Create a payroll run for a month', description: 'Creates a DRAFT with one payslip per active employee who has a contract in the month. Rates are the statutory rates in force at the end of the month; approved unpaid leave reduces gross. One run per period (409 PAYROLL_RUN_EXISTS).', access: W, body: createRunSchema, responses: { 201: { description: 'The draft run', schema: runDetail } } });
documentRoute({ method: 'get', path: '/api/v1/payroll/runs/:id', tag: 'Payroll', summary: 'Payroll run with payslips and totals', access: R, params: idParams, responses: { 200: { description: 'The run', schema: runDetail } } });
documentRoute({ method: 'put', path: '/api/v1/payroll/runs/:id/payslips/:payslipId', tag: 'Payroll', summary: 'Adjust a payslip while the run is a draft', description: 'Allowances, overtime, other deductions and unpaid days; the payslip is recalculated. 409 PAYROLL_RUN_LOCKED once approved.', access: W, params: idParams.extend({ payslipId: z.string().uuid() }), body: updatePayslipSchema, responses: { 200: { description: 'The recalculated payslip', schema: payslip } } });
documentRoute({ method: 'post', path: '/api/v1/payroll/runs/:id/approve', tag: 'Payroll', summary: 'Approve a payroll run', description: 'Freezes the run and posts the journal entry: Dr salaries (gross) and employer contributions; Cr PAYE, RSSB, other deductions and net salaries payable. Refused (422 NEGATIVE_NET_PAY) when any net pay is negative.', access: A, params: idParams, responses: { 200: { description: 'The approved run', schema: runDetail } } });
documentRoute({ method: 'post', path: '/api/v1/payroll/runs/:id/mark-paid', tag: 'Payroll', summary: 'Mark an approved run as paid', description: 'Posts Dr net salaries payable / Cr bank (or the payment method account).', access: A, params: idParams, body: markPaidSchema, responses: { 200: { description: 'The paid run', schema: runDetail } } });
documentRoute({ method: 'get', path: '/api/v1/payroll/runs/:id/payslips', tag: 'Payroll', summary: 'Payslips of a run', access: R, params: idParams, responses: { 200: { description: 'Payslips', schema: z.object({ data: z.array(payslip) }) } } });
documentRoute({ method: 'get', path: '/api/v1/payroll/runs/:id/payslips.pdf', tag: 'Payroll', summary: 'All payslips of a run as one PDF', access: R, params: idParams, responses: { 200: file('PDF, one page per employee (audited as EXPORT)') } });
documentRoute({ method: 'get', path: '/api/v1/payroll/runs/:id/summary.xls', tag: 'Payroll', summary: 'Statutory summary of a run', description: 'One row per employee with PAYE, RSSB, CBHI and employer contributions, to help the declarations. Excel (SpreadsheetML).', access: R, params: idParams, responses: { 200: file('Excel file (audited as EXPORT)') } });
documentRoute({ method: 'get', path: '/api/v1/payroll/payslips/:id.pdf', tag: 'Payroll', summary: 'One payslip as PDF', access: R, params: idParams, responses: { 200: file('PDF (audited as EXPORT)') } });
documentRoute({ method: 'get', path: '/api/v1/payroll/rates', tag: 'Payroll', summary: 'Statutory rates', description: 'PAYE bands, RSSB pension and maternity, CBHI, each with the date it takes effect. The rows created for a new company are placeholders (verified false): confirm them with RRA and RSSB before the first real run.', access: R, responses: { 200: { description: 'Rates, latest first per code', schema: z.object({ data: z.array(rate) }) } } });
documentRoute({ method: 'put', path: '/api/v1/payroll/rates', tag: 'Payroll', summary: 'Set a statutory rate from a date', description: 'Adds (or corrects) the value of a code that applies from validFrom. Older months keep the rate that was in force. value: PAYE_BANDS {deductContributions, bands:[{upTo,rate}]}; CBHI {enabled, rate}; others {rate}. Rates are fractions (0.06 = 6%).', access: W, body: saveRateSchema, responses: { 200: { description: 'The rate', schema: rate } } });
