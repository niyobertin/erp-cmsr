import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { Decimal } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { calculatePayslip, payeOf, type Rates } from './payroll.calculator.js';

const app = createApp();
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let clerk: Awaited<ReturnType<typeof createTestUser>>;
const admin = () => setup.admin.auth;

// The seeded placeholder rates (verified = false): worked examples below use these.
const rates: Rates = {
  paye: { deductContributions: true, bands: [{ upTo: 60000, rate: 0 }, { upTo: 100000, rate: 0.1 }, { upTo: 200000, rate: 0.2 }, { upTo: null, rate: 0.3 }] },
  pensionEe: 0.06, pensionEr: 0.06, maternityEe: 0.003, maternityEr: 0.003, cbhi: { enabled: true, rate: 0.005 },
};
const input = (over: object = {}) => ({ baseSalary: 300000, workingDays: 22, unpaidDays: 0, allowances: 0, overtime: 0, otherDeduction: 0, ...over });
const amountOf = (lines: { code: string; amount: Decimal }[], code: string) => lines.find((l) => l.code === code)?.amount.toFixed(2);

describe('payroll calculator (CMSR-75)', () => {
  it('taxes each slice of income at its own band', () => {
    expect(payeOf(new Decimal(50000), rates.paye.bands).toFixed(2)).toBe('0.00');
    expect(payeOf(new Decimal(100000), rates.paye.bands).toFixed(2)).toBe('4000.00');
    expect(payeOf(new Decimal(281100), rates.paye.bands).toFixed(2)).toBe('48330.00');
  });

  it('works a 300,000 salary through: PAYE, pension, maternity, CBHI, net, employer part', () => {
    const calc = calculatePayslip(input(), rates);
    expect(calc.gross.toFixed(2)).toBe('300000.00');
    expect(amountOf(calc.deductions, 'RSSB_PENSION_EE')).toBe('18000.00');
    expect(amountOf(calc.deductions, 'RSSB_MATERNITY_EE')).toBe('900.00');
    expect(amountOf(calc.deductions, 'PAYE')).toBe('48330.00');
    expect(amountOf(calc.deductions, 'CBHI')).toBe('1163.85');
    expect(calc.netPay.toFixed(2)).toBe('231606.15');
    expect(amountOf(calc.employer, 'RSSB_PENSION_ER')).toBe('18000.00');
    expect(amountOf(calc.employer, 'RSSB_MATERNITY_ER')).toBe('900.00');
  });

  it('takes unpaid days off gross and adds allowances, overtime and other deductions', () => {
    const calc = calculatePayslip(input({ baseSalary: 220000, unpaidDays: 2, allowances: 10000, overtime: 5000, otherDeduction: 7000 }), rates);
    expect(calc.gross.toFixed(2)).toBe('215000.00'); // 220000 - 20000 + 10000 + 5000
    expect(amountOf(calc.deductions, 'OTHER')).toBe('7000.00');
    expect(calc.netPay.plus(calc.totalDeductions).toFixed(2)).toBe('215000.00');
  });

  it('leaves out CBHI when it is switched off', () => {
    expect(amountOf(calculatePayslip(input(), { ...rates, cbhi: { enabled: false, rate: 0.005 } }).deductions, 'CBHI')).toBeUndefined();
  });
});

beforeAll(async () => {
  setup = await createTestCompany('PAYROLL TEST LTD');
  clerk = await createTestUser({ companyId: setup.company.id, branchIds: [setup.hq.id], roleId: setup.roles.Cashier });
  const person = async (fullName: string, salary: number, start = '2026-01-01') => {
    const e = await request(app).post('/api/v1/employees').set(admin()).send({ branchId: setup.hq.id, fullName, hireDate: '2025-01-06', position: 'Staff' });
    expect(e.status).toBe(201);
    const c = await request(app).post(`/api/v1/employees/${e.body.id}/contracts`).set(admin()).send({ type: 'PERMANENT', startDate: start, grossSalary: salary });
    expect(c.status).toBe(201);
    return e.body.id as string;
  };
  await person('Alice Uwase', 300000);
  await person('Bob Habimana', 120000);
});

describe('payroll runs', () => {
  let runId: string;
  let aliceSlip: string;

  it('creates a draft with one payslip per employee, from the HR contracts', async () => {
    const res = await request(app).post('/api/v1/payroll/runs').set(admin()).send({ period: '2026-11' });
    expect(res.status).toBe(201);
    runId = res.body.id;
    expect(res.body).toMatchObject({ status: 'DRAFT', employees: 2, ratesVerified: false });
    const alice = res.body.payslips.find((s: { employeeName: string }) => s.employeeName === 'Alice Uwase');
    aliceSlip = alice.id;
    expect(alice.netPay).toBe('231606.15');
    expect(res.body.totals.gross).toBe('420000.00');
    expect((await request(app).post('/api/v1/payroll/runs').set(admin()).send({ period: '2026-11' })).body.error.code).toBe('PAYROLL_RUN_EXISTS');
  });

  it('recalculates when inputs are adjusted while a draft', async () => {
    const res = await request(app).put(`/api/v1/payroll/runs/${runId}/payslips/${aliceSlip}`).set(admin()).send({ allowances: 20000, overtime: 0, otherDeduction: 0, unpaidDays: 0 });
    expect(res.status).toBe(200);
    expect(res.body.gross).toBe('320000.00');
    expect(Number(res.body.netPay)).toBeGreaterThan(231606.15);
    await request(app).put(`/api/v1/payroll/runs/${runId}/payslips/${aliceSlip}`).set(admin()).send({ allowances: 0, overtime: 0, otherDeduction: 0, unpaidDays: 0 }).expect(200);
  });

  it('refuses to approve a negative net pay', async () => {
    const res = await request(app).put(`/api/v1/payroll/runs/${runId}/payslips/${aliceSlip}`).set(admin()).send({ allowances: 0, overtime: 0, otherDeduction: 900000, unpaidDays: 0 });
    expect(res.status).toBe(200);
    const approve = await request(app).post(`/api/v1/payroll/runs/${runId}/approve`).set(admin());
    expect(approve.status).toBe(422);
    expect(approve.body.error.code).toBe('NEGATIVE_NET_PAY');
    await request(app).put(`/api/v1/payroll/runs/${runId}/payslips/${aliceSlip}`).set(admin()).send({ allowances: 0, overtime: 0, otherDeduction: 0, unpaidDays: 0 }).expect(200);
  });

  it('only payroll.approve approves; the approved run posts a balanced entry and is frozen', async () => {
    expect((await request(app).post(`/api/v1/payroll/runs/${runId}/approve`).set(clerk.auth)).status).toBe(403);
    const res = await request(app).post(`/api/v1/payroll/runs/${runId}/approve`).set(admin());
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('APPROVED');

    const entry = await prisma.journalEntry.findFirstOrThrow({ where: { companyId: setup.company.id, sourceType: 'PAYROLL', sourceId: runId }, include: { lines: { include: { account: true } } } });
    const total = (side: 'debit' | 'credit') => entry.lines.reduce((a, l) => a.plus(l[side].toString()), new Decimal(0));
    expect(total('debit').toFixed(2)).toBe(total('credit').toFixed(2));
    const bucket = (code: string, side: 'debit' | 'credit') => entry.lines.filter((l) => l.account.code === code).reduce((a, l) => a.plus(l[side].toString()), new Decimal(0)).toFixed(2);
    expect(bucket('6300', 'debit')).toBe('420000.00'); // gross salaries
    expect(bucket('6310', 'debit')).toBe('26460.00'); // employer RSSB: 6.3% of gross
    expect(Number(bucket('2300', 'credit'))).toBeGreaterThan(0); // PAYE
    expect(bucket('2330', 'credit')).toBe(res.body.totals.net); // net salaries payable

    expect((await request(app).put(`/api/v1/payroll/runs/${runId}/payslips/${aliceSlip}`).set(admin()).send({ allowances: 1, overtime: 0, otherDeduction: 0, unpaidDays: 0 })).body.error.code).toBe('PAYROLL_RUN_LOCKED');
    expect((await request(app).post(`/api/v1/payroll/runs/${runId}/approve`).set(admin())).body.error.code).toBe('PAYROLL_RUN_LOCKED');
    // The database refuses it too, whatever the API does.
    await expect(prisma.payslip.update({ where: { id: aliceSlip }, data: { netPay: 1 } })).rejects.toThrow();
    await expect(prisma.payrollRun.delete({ where: { id: runId } })).rejects.toThrow();
  });

  it('marks the run paid: Dr net salaries payable / Cr bank, once', async () => {
    const res = await request(app).post(`/api/v1/payroll/runs/${runId}/mark-paid`).set(admin()).send({});
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PAID');
    const entry = await prisma.journalEntry.findFirstOrThrow({ where: { companyId: setup.company.id, sourceType: 'PAYMENT', sourceId: runId }, include: { lines: { include: { account: true } } } });
    expect(entry.lines.find((l) => l.account.code === '2330')?.debit.toFixed(2)).toBe(res.body.totals.net);
    expect((await request(app).post(`/api/v1/payroll/runs/${runId}/mark-paid`).set(admin()).send({})).body.error.code).toBe('PAYROLL_RUN_PAID');
  });

  it('produces a payslip PDF, a run PDF and the statutory summary', async () => {
    const pdf = await request(app).get(`/api/v1/payroll/payslips/${aliceSlip}.pdf`).set(admin()).buffer().parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const all = await request(app).get(`/api/v1/payroll/runs/${runId}/payslips.pdf`).set(admin()).buffer().parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c: Buffer) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect((all.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const xls = await request(app).get(`/api/v1/payroll/runs/${runId}/summary.xls`).set(admin());
    expect(xls.text).toContain('Alice Uwase');
    expect(xls.text).toContain('PAYE');
  });
});

describe('statutory rates', () => {
  it('lists placeholders as unverified and applies a rate change from its date only', async () => {
    const list = await request(app).get('/api/v1/payroll/rates').set(admin());
    expect(list.body.data.every((r: { verified: boolean }) => r.verified === false)).toBe(true);
    expect(list.body.data).toHaveLength(6);
    await request(app).put('/api/v1/payroll/rates').set(admin()).send({ code: 'RSSB_PENSION_EE', validFrom: '2026-12-01', verified: true, value: { rate: 0.08 } }).expect(200);
    const nov = (await request(app).get('/api/v1/payroll/runs').set(admin())).body.data.find((r: { period: string }) => r.period === '2026-11');
    expect(nov.totals.deductions.RSSB_PENSION_EE).toBe('25200.00'); // November kept 6%
    const dec = await request(app).post('/api/v1/payroll/runs').set(admin()).send({ period: '2026-12' });
    expect(dec.body.totals.deductions.RSSB_PENSION_EE).toBe('33600.00'); // 8% of 420,000
  });

  it('rejects wrong values and needs payroll.manage', async () => {
    expect((await request(app).put('/api/v1/payroll/rates').set(admin()).send({ code: 'CBHI', validFrom: '2026-12-01', value: { rate: 5 } })).body.error.code).toBe('RATE_VALUE_INVALID');
    expect((await request(app).put('/api/v1/payroll/rates').set(admin()).send({ code: 'PAYE_BANDS', validFrom: '2026-12-01', value: { deductContributions: true, bands: [{ upTo: 100, rate: 0.1 }, { upTo: 50, rate: 0.2 }, { upTo: null, rate: 0.3 }] } })).body.error.code).toBe('RATE_VALUE_INVALID');
    expect((await request(app).put('/api/v1/payroll/rates').set(clerk.auth).send({ code: 'CBHI', validFrom: '2026-12-01', value: { enabled: true, rate: 0.01 } })).status).toBe(403);
    expect((await request(app).get('/api/v1/payroll/runs').set(clerk.auth)).status).toBe(403);
  });
});
