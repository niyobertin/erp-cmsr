import { z } from 'zod';
import type { AccountTypeName } from './accounting.js';

/** CMSR-73: trial balance, profit & loss, balance sheet, month-end close. Same permissions as the other finance reads. */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd');
const format = z.enum(['json', 'csv', 'xls', 'pdf']).default('json');
const branch = z.string().uuid().optional();

export const trialBalanceQuerySchema = z.object({ asOf: day.optional(), from: day.optional(), branchId: branch, format });
export type TrialBalanceQuery = z.output<typeof trialBalanceQuerySchema>;
export const profitLossQuerySchema = z.object({
  from: day.optional(),
  to: day.optional(),
  branchId: branch,
  compare: z.enum(['previousPeriod', 'previousYear']).optional(),
  format,
});
export type ProfitLossQuery = z.output<typeof profitLossQuerySchema>;
export const balanceSheetQuerySchema = z.object({ asOf: day.optional(), branchId: branch, format });
export type BalanceSheetQuery = z.output<typeof balanceSheetQuerySchema>;
export const periodParamsSchema = z.object({ period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use yyyy-mm') });

export type StatementScope = { branchId: string | null; branchName: string | null; consolidated: boolean };

/** Debit-positive balances: a negative number is a credit balance. */
export type TrialBalanceRowDto = {
  accountId: string;
  code: string;
  name: string;
  type: AccountTypeName;
  opening: string;
  debit: string;
  credit: string;
  closing: string;
};
export type TrialBalanceDto = {
  scope: StatementScope;
  from: string;
  asOf: string;
  rows: TrialBalanceRowDto[];
  totals: { opening: string; debit: string; credit: string; closing: string };
  /** Debits = credits for the period, and the opening and closing balances net to zero. */
  balanced: boolean;
};

export type PlRowDto = { accountId: string; code: string; name: string; parentCode: string | null; amount: string; compare: string | null };
export type ProfitLossDto = {
  scope: StatementScope;
  from: string;
  to: string;
  compareFrom: string | null;
  compareTo: string | null;
  income: PlRowDto[];
  costOfSales: PlRowDto[];
  expenses: PlRowDto[];
  totals: {
    income: string;
    costOfSales: string;
    grossProfit: string;
    expenses: string;
    netProfit: string;
    compare: { income: string; costOfSales: string; grossProfit: string; expenses: string; netProfit: string } | null;
  };
};

export type BsRowDto = { accountId: string | null; code: string | null; name: string; amount: string };
export type BalanceSheetDto = {
  scope: StatementScope;
  asOf: string;
  assets: BsRowDto[];
  liabilities: BsRowDto[];
  equity: BsRowDto[];
  totals: { assets: string; liabilities: string; equity: string; liabilitiesAndEquity: string };
  balanced: boolean;
};

export type PeriodDto = { period: string; year: number; month: number; status: 'OPEN' | 'CLOSED'; closedAt: string | null; closedBy: string | null; entryCount: number; closable: boolean };
