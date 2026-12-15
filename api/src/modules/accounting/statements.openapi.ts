import { FINANCE_READ_PERMISSIONS, FINANCE_WRITE_PERMISSIONS, ACCOUNT_TYPES, balanceSheetQuerySchema, periodParamsSchema, profitLossQuerySchema, trialBalanceQuerySchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Financial statements';
const money = z.string().openapi({ example: '1250000.00' });
const scope = z.object({ branchId: z.string().uuid().nullable(), branchName: z.string().nullable(), consolidated: z.boolean() });

const tb = registry.register(
  'TrialBalance',
  z.object({
    scope,
    from: z.string(),
    asOf: z.string(),
    rows: z.array(z.object({ accountId: z.string().uuid(), code: z.string(), name: z.string(), type: z.enum(ACCOUNT_TYPES), opening: money, debit: money, credit: money, closing: money })),
    totals: z.object({ opening: money, debit: money, credit: money, closing: money }),
    balanced: z.boolean().openapi({ description: 'Debits equal credits and the opening and closing balances net to zero' }),
  }),
);
const plRow = z.object({ accountId: z.string().uuid(), code: z.string(), name: z.string(), parentCode: z.string().nullable(), amount: money, compare: money.nullable() });
const pl = registry.register(
  'ProfitLoss',
  z.object({
    scope,
    from: z.string(),
    to: z.string(),
    compareFrom: z.string().nullable(),
    compareTo: z.string().nullable(),
    income: z.array(plRow),
    costOfSales: z.array(plRow),
    expenses: z.array(plRow),
    totals: z.object({ income: money, costOfSales: money, grossProfit: money, expenses: money, netProfit: money, compare: z.object({ income: money, costOfSales: money, grossProfit: money, expenses: money, netProfit: money }).nullable() }),
  }),
);
const bsRow = z.object({ accountId: z.string().uuid().nullable(), code: z.string().nullable(), name: z.string(), amount: money });
const bs = registry.register(
  'BalanceSheet',
  z.object({ scope, asOf: z.string(), assets: z.array(bsRow), liabilities: z.array(bsRow), equity: z.array(bsRow), totals: z.object({ assets: money, liabilities: money, equity: money, liabilitiesAndEquity: money }), balanced: z.boolean() }),
);
const period = registry.register(
  'FiscalPeriod',
  z.object({ period: z.string().openapi({ example: '2026-11' }), year: z.number().int(), month: z.number().int(), status: z.enum(['OPEN', 'CLOSED']), closedAt: z.string().datetime().nullable(), closedBy: z.string().nullable(), entryCount: z.number().int(), closable: z.boolean() }),
);
const branchNote = 'branchId limits it to one branch (you must be assigned to it); without it the statement is consolidated and only users who can see every branch get it (CONSOLIDATED_NOT_ALLOWED). format=csv|xls|pdf downloads the same statement (audited as EXPORT).';
const errors = { 403: { description: 'BRANCH_FORBIDDEN or CONSOLIDATED_NOT_ALLOWED' }, 422: { description: 'PERIOD_INVALID' } };

documentRoute({
  method: 'get',
  path: '/api/v1/accounting/trial-balance',
  tag,
  summary: 'Trial balance',
  description: `Per account: opening balance (before from, default 1 January of asOf), debits and credits in from..asOf, closing balance. Balances are debit-positive. "balanced" is true when debits equal credits and the balances net to zero. ${branchNote}`,
  access: FINANCE_READ_PERMISSIONS,
  query: trialBalanceQuerySchema,
  responses: { 200: { description: 'Trial balance', schema: tb }, ...errors },
});
documentRoute({
  method: 'get',
  path: '/api/v1/accounting/profit-loss',
  tag,
  summary: 'Profit and loss',
  description: `Income, cost of sales (accounts 5xxx) and expenses for from..to (default: this month), gross and net profit, optional comparison column (previousPeriod = the same number of days just before; previousYear = the same dates a year earlier). ${branchNote}`,
  access: FINANCE_READ_PERMISSIONS,
  query: profitLossQuerySchema,
  responses: { 200: { description: 'Profit and loss', schema: pl }, ...errors },
});
documentRoute({
  method: 'get',
  path: '/api/v1/accounting/balance-sheet',
  tag,
  summary: 'Balance sheet',
  description: `Assets, liabilities and equity as of a day. Equity includes retained earnings of earlier years and the current year's earnings (cumulative profit and loss). "balanced" is true when assets equal liabilities plus equity. ${branchNote}`,
  access: FINANCE_READ_PERMISSIONS,
  query: balanceSheetQuerySchema,
  responses: { 200: { description: 'Balance sheet', schema: bs }, ...errors },
});
documentRoute({
  method: 'get',
  path: '/api/v1/accounting/periods',
  tag,
  summary: 'Months and their close status',
  description: 'From the month of the first journal entry to the current month, newest first. A month is closable once it has ended.',
  access: FINANCE_READ_PERMISSIONS,
  responses: { 200: { description: 'Periods', schema: z.array(period) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/accounting/periods/:period/close',
  tag,
  summary: 'Close a month',
  description: 'Final. A closed month takes no journal entry dated in it: a manual entry is refused with 409 PERIOD_CLOSED (a database trigger enforces it too); automatic postings of business documents are dated today instead and say so in their memo. Audited.',
  access: FINANCE_WRITE_PERMISSIONS,
  params: periodParamsSchema,
  responses: { 200: { description: 'The closed period', schema: period }, 409: { description: 'PERIOD_ALREADY_CLOSED' }, 422: { description: 'PERIOD_NOT_ENDED' } },
});
