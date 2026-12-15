import { Prisma } from '@prisma/client';
import {
  Decimal,
  PAYSLIP_LINE_LABELS,
  type CreateRunInput,
  type MarkPaidInput,
  type PayrollRunDetailDto,
  type PayrollRunDto,
  type PayrollTotalsDto,
  type PayslipDto,
  type PayslipLineDto,
  type UpdatePayslipInput,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { accountingHook } from '../accounting/accounting.hooks.js';
import { calculatePayslip, type CalcLine, type Rates } from './payroll.calculator.js';
import { ratesOn } from './rates.service.js';

/**
 * Monthly payroll (CMSR-75). A run is created as DRAFT with one payslip per employee who has a contract in the month;
 * inputs (allowances, overtime, other deductions, unpaid days) can be adjusted while it is a draft. Approving posts the
 * journal entry and freezes the run (also enforced by database triggers); marking it paid moves the net pay out of the bank.
 */
export type PayrollCtx = { userId: string; companyId: string; ip?: string };
type Tx = Prisma.TransactionClient;
type SlipRow = Prisma.PayslipGetPayload<object>;
type StoredLine = { code: string; amount: string; base: string; rate: number | null };

const fix = (value: Decimal.Value) => new Decimal(value).toFixed(2);
const periodEnd = (period: string) => {
  const [year, month] = period.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};
const weekdaysBetween = (from: Date, to: Date) => {
  let count = 0;
  for (let d = from; d <= to; d = new Date(d.getTime() + 86_400_000)) if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) count += 1;
  return count;
};
const monthBounds = (period: string) => {
  const [year, month] = period.split('-').map(Number) as [number, number];
  return { start: new Date(Date.UTC(year, month - 1, 1)), end: new Date(Date.UTC(year, month, 0)) };
};

const toStored = (lines: CalcLine[]): StoredLine[] => lines.map((l) => ({ code: l.code, amount: fix(l.amount), base: fix(l.base), rate: l.rate }));
const toLineDto = (l: StoredLine): PayslipLineDto => ({ code: l.code, label: PAYSLIP_LINE_LABELS[l.code] ?? l.code, amount: l.amount, base: l.base, rate: l.rate === null ? null : String(l.rate) });
const sum = (lines: StoredLine[]) => lines.reduce((total, l) => total.plus(l.amount), new Decimal(0));

function toPayslip(row: SlipRow, period: string): PayslipDto {
  const deductions = row.lines as unknown as StoredLine[];
  const employer = row.employerLines as unknown as StoredLine[];
  return {
    id: row.id,
    runId: row.runId,
    period,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    position: row.position,
    baseSalary: fix(row.baseSalary.toString()),
    workingDays: row.workingDays,
    unpaidDays: new Decimal(row.unpaidDays.toString()).toFixed(1),
    allowances: fix(row.allowances.toString()),
    overtime: fix(row.overtime.toString()),
    otherDeduction: fix(row.otherDeduction.toString()),
    gross: fix(row.gross.toString()),
    deductions: deductions.map(toLineDto),
    employerContributions: employer.map(toLineDto),
    totalDeductions: fix(sum(deductions)),
    netPay: fix(row.netPay.toString()),
  };
}

export function totalsOf(slips: SlipRow[]): PayrollTotalsDto {
  const byCode = (key: 'lines' | 'employerLines') => {
    const totals = new Map<string, Decimal>();
    for (const slip of slips) for (const l of slip[key] as unknown as StoredLine[]) totals.set(l.code, (totals.get(l.code) ?? new Decimal(0)).plus(l.amount));
    return totals;
  };
  const ded = byCode('lines');
  const er = byCode('employerLines');
  const add = (map: Map<string, Decimal>) => [...map.values()].reduce((a, b) => a.plus(b), new Decimal(0));
  const obj = (map: Map<string, Decimal>) => Object.fromEntries([...map].map(([k, v]) => [k, fix(v)]));
  return {
    gross: fix(slips.reduce((a, s) => a.plus(s.gross.toString()), new Decimal(0))),
    deductions: obj(ded),
    totalDeductions: fix(add(ded)),
    employer: obj(er),
    totalEmployer: fix(add(er)),
    net: fix(slips.reduce((a, s) => a.plus(s.netPay.toString()), new Decimal(0))),
  };
}

const toRun = (run: Prisma.PayrollRunGetPayload<{ include: { payslips: true } }>): PayrollRunDto => ({
  id: run.id,
  period: run.period,
  status: run.status,
  employees: run.payslips.length,
  totals: totalsOf(run.payslips),
  createdAt: run.createdAt.toISOString(),
  approvedAt: run.approvedAt?.toISOString() ?? null,
  paidAt: run.paidAt?.toISOString() ?? null,
});

export async function listRuns(companyId: string): Promise<PayrollRunDto[]> {
  const runs = await prisma.payrollRun.findMany({ where: { companyId }, include: { payslips: true }, orderBy: { period: 'desc' } });
  return runs.map(toRun);
}

async function loadRun(tx: Tx | typeof prisma, id: string, companyId: string) {
  const run = await tx.payrollRun.findFirst({ where: { id, companyId }, include: { payslips: { orderBy: { employeeName: 'asc' } } } });
  if (!run) throw new AppError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found');
  return run;
}

export async function getRun(id: string, companyId: string): Promise<PayrollRunDetailDto> {
  const run = await loadRun(prisma, id, companyId);
  const { allVerified } = await prisma.$transaction((tx) => ratesOn(tx, companyId, periodEnd(run.period)));
  return { ...toRun(run), payslips: run.payslips.map((s) => toPayslip(s, run.period)), ratesVerified: allVerified };
}

export async function getPayslip(id: string, companyId: string): Promise<PayslipDto> {
  const slip = await prisma.payslip.findFirst({ where: { id, run: { companyId } }, include: { run: { select: { period: true } } } });
  if (!slip) throw new AppError(404, 'PAYSLIP_NOT_FOUND', 'Payslip not found');
  return toPayslip(slip, slip.run.period);
}

export async function createRun(input: CreateRunInput, ctx: PayrollCtx): Promise<PayrollRunDetailDto> {
  const { start, end } = monthBounds(input.period);
  const id = await prisma.$transaction(async (tx) => {
    if (await tx.payrollRun.findUnique({ where: { companyId_period: { companyId: ctx.companyId, period: input.period } } })) {
      throw new AppError(409, 'PAYROLL_RUN_EXISTS', `A payroll run for ${input.period} already exists`);
    }
    const { rates } = await ratesOn(tx, ctx.companyId, periodEnd(input.period));
    const employees = await tx.employee.findMany({
      where: { companyId: ctx.companyId, active: true, hireDate: { lte: end }, contracts: { some: { startDate: { lte: end }, OR: [{ endDate: null }, { endDate: { gte: start } }] } } },
      include: { contracts: true },
      orderBy: { fullName: 'asc' },
    });
    if (employees.length === 0) throw new AppError(422, 'NO_EMPLOYEES', 'No active employee has a contract in this month');
    const workingDays = weekdaysBetween(start, end);
    const leaves = await tx.leaveRequest.findMany({ where: { employeeId: { in: employees.map((e) => e.id) }, type: 'UNPAID', status: 'APPROVED', fromDate: { lte: end }, toDate: { gte: start } } });

    const run = await tx.payrollRun.create({ data: { companyId: ctx.companyId, period: input.period, createdById: ctx.userId } });
    for (const employee of employees) {
      // The contract that covers the latest day of the month sets the salary.
      const contract = [...employee.contracts].filter((c) => c.startDate <= end && (!c.endDate || c.endDate >= start)).sort((a, b) => b.startDate.getTime() - a.startDate.getTime())[0]!;
      const unpaid = leaves.filter((l) => l.employeeId === employee.id).reduce((days, l) => days + weekdaysBetween(l.fromDate > start ? l.fromDate : start, l.toDate < end ? l.toDate : end), 0);
      const calc = calculatePayslip({ baseSalary: contract.grossSalary.toString(), workingDays, unpaidDays: unpaid, allowances: 0, overtime: 0, otherDeduction: 0 }, rates);
      await tx.payslip.create({
        data: {
          runId: run.id, employeeId: employee.id, employeeName: employee.fullName, position: employee.position, baseSalary: fix(contract.grossSalary.toString()), workingDays, unpaidDays: unpaid,
          gross: fix(calc.gross), lines: toStored(calc.deductions) as unknown as Prisma.InputJsonValue, employerLines: toStored(calc.employer) as unknown as Prisma.InputJsonValue, netPay: fix(calc.netPay),
        },
      });
    }
    await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'PayrollRun', entityId: run.id, after: { period: input.period, employees: employees.length }, ip: ctx.ip });
    return run.id;
  });
  return getRun(id, ctx.companyId);
}

export async function updatePayslip(runId: string, payslipId: string, input: UpdatePayslipInput, ctx: PayrollCtx): Promise<PayslipDto> {
  await prisma.$transaction(async (tx) => {
    const run = await loadRun(tx, runId, ctx.companyId);
    if (run.status !== 'DRAFT') throw new AppError(409, 'PAYROLL_RUN_LOCKED', 'This run is approved: its payslips can no longer change');
    const slip = run.payslips.find((s) => s.id === payslipId);
    if (!slip) throw new AppError(404, 'PAYSLIP_NOT_FOUND', 'Payslip not found');
    if (input.unpaidDays > slip.workingDays) throw new AppError(422, 'UNPAID_DAYS_TOO_MANY', `The month has ${slip.workingDays} working days`, { field: 'unpaidDays' });
    const { rates } = await ratesOn(tx, ctx.companyId, periodEnd(run.period));
    const calc = calculatePayslip({ baseSalary: slip.baseSalary.toString(), workingDays: slip.workingDays, unpaidDays: input.unpaidDays, allowances: input.allowances, overtime: input.overtime, otherDeduction: input.otherDeduction }, rates as Rates);
    await tx.payslip.update({
      where: { id: payslipId },
      data: { unpaidDays: input.unpaidDays, allowances: fix(input.allowances), overtime: fix(input.overtime), otherDeduction: fix(input.otherDeduction), gross: fix(calc.gross), lines: toStored(calc.deductions) as unknown as Prisma.InputJsonValue, employerLines: toStored(calc.employer) as unknown as Prisma.InputJsonValue, netPay: fix(calc.netPay) },
    });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'Payslip', entityId: payslipId, before: { allowances: fix(slip.allowances.toString()), overtime: fix(slip.overtime.toString()), otherDeduction: fix(slip.otherDeduction.toString()), unpaidDays: slip.unpaidDays.toString(), net: fix(slip.netPay.toString()) }, after: { ...input, net: fix(calc.netPay) }, ip: ctx.ip });
  });
  return getPayslip(payslipId, ctx.companyId);
}

export async function approveRun(id: string, ctx: PayrollCtx): Promise<PayrollRunDetailDto> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PayrollRun" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const run = await loadRun(tx, id, ctx.companyId);
    if (run.status !== 'DRAFT') throw new AppError(409, 'PAYROLL_RUN_LOCKED', `This run is already ${run.status.toLowerCase()}`);
    const negative = run.payslips.filter((s) => new Decimal(s.netPay.toString()).lt(0));
    if (negative.length > 0) throw new AppError(422, 'NEGATIVE_NET_PAY', `Net pay is negative for ${negative.map((s) => s.employeeName).join(', ')}: reduce their deductions first`, { employees: negative.map((s) => s.employeeId) });
    await tx.payrollRun.update({ where: { id }, data: { status: 'APPROVED', approvedById: ctx.userId, approvedAt: new Date() } });
    await accountingHook.postPayroll(tx, id, ctx.userId);
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'PayrollRun', entityId: id, before: { status: 'DRAFT' }, after: { status: 'APPROVED', period: run.period, ...totalsOf(run.payslips) }, ip: ctx.ip });
  });
  return getRun(id, ctx.companyId);
}

export async function markPaid(id: string, input: MarkPaidInput, ctx: PayrollCtx): Promise<PayrollRunDetailDto> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "PayrollRun" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const run = await loadRun(tx, id, ctx.companyId);
    if (run.status !== 'APPROVED') throw new AppError(409, run.status === 'PAID' ? 'PAYROLL_RUN_PAID' : 'PAYROLL_RUN_NOT_APPROVED', run.status === 'PAID' ? 'This run is already paid' : 'Approve the run before paying it');
    if (input.bankAccountId && !(await tx.bankAccount.findFirst({ where: { id: input.bankAccountId, companyId: ctx.companyId, active: true } }))) throw new AppError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Bank account not found', { field: 'bankAccountId' });
    await tx.payrollRun.update({ where: { id }, data: { status: 'PAID', paidById: ctx.userId, paidAt: new Date() } });
    await accountingHook.postPayrollPayment(tx, id, ctx.userId, { bankAccountId: input.bankAccountId ?? null, methodCd: input.methodCd ?? '04' });
    await auditService.record(tx, { userId: ctx.userId, action: 'UPDATE', entity: 'PayrollRun', entityId: id, before: { status: 'APPROVED' }, after: { status: 'PAID', bankAccountId: input.bankAccountId ?? null }, ip: ctx.ip });
  });
  return getRun(id, ctx.companyId);
}
