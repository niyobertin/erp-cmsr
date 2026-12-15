import { overviewQuerySchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';
import { DASHBOARD_ACCESS } from './dashboard.routes.js';

const moneyString = (example: string) =>
  z.string().openapi({ example, description: 'Amount in RWF with 2 decimals (string, no floats)' });
const kpi = (example: string) =>
  z.object({
    amount: moneyString(example),
    changePct: z
      .string()
      .nullable()
      .openapi({
        example: '18.2',
        description: 'Change vs the previous period of the same length; null when that was 0',
      }),
  });

const summarySchema = registry.register(
  'DashboardSummary',
  z.object({
    period: z.object({
      from: z.string().openapi({ example: '2026-11-01' }),
      to: z.string().openapi({ example: '2026-11-30' }),
    }),
    kpis: z.object({
      sales: kpi('12450000.00'),
      purchases: kpi('7320000.00'),
      grossProfit: kpi('5130000.00'),
      expenses: kpi('1980000.00'),
    }),
    performance: z.array(
      z.object({
        date: z.string().openapi({ example: '2026-11-01' }),
        sales: moneyString('420000.00'),
        purchases: moneyString('250000.00'),
      }),
    ),
    cash: z.object({
      total: moneyString('8750000.00'),
      cashOnHand: moneyString('2350000.00'),
      bank: moneyString('6400000.00'),
    }),
    inventory: z.object({
      totalItems: z.number().int().openapi({ example: 48 }),
      lowStock: z
        .number()
        .int()
        .openapi({ example: 6, description: 'Items with 0 < quantity <= reorder level' }),
      outOfStock: z.number().int().openapi({ example: 3, description: 'Items with quantity <= 0' }),
      stockValue: moneyString('24860000.00'),
    }),
    recentTransactions: z.array(
      z.object({
        id: z.string().uuid(),
        type: z.enum(['SALE', 'PURCHASE', 'EXPENSE']),
        reference: z.string().openapi({ example: 'INV-5155' }),
        description: z.string().openapi({ example: 'ABC Ltd' }),
        amount: moneyString('450000.00'),
        at: z.string().datetime(),
      }),
    ),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/dashboard/summary',
  tag: 'Dashboard',
  summary: 'Business summary of the active branch',
  description:
    'KPIs (approved sales, purchases, gross profit = sales minus cost of goods sold, expenses) with the change vs the previous period of the same length, daily sales and purchases, cash and bank balances, inventory counts and the 5 latest transactions. `from`/`to` are Kigali calendar days (inclusive); without them the current month is used.',
  access: DASHBOARD_ACCESS,
  branchScoped: true,
  query: z.object({
    from: z.string().optional().openapi({ example: '2026-11-01' }),
    to: z.string().optional().openapi({ example: '2026-11-30' }),
  }),
  responses: { 200: { description: 'Dashboard summary', schema: summarySchema } },
});

const money = moneyString('1250000.00');
const overviewSchema = registry.register(
  'DashboardOverview',
  z.object({
    branchId: z.string().uuid(),
    date: z.string(),
    generatedAt: z.string().datetime(),
    sales: z.object({ today: money, yesterday: money, lastWeek: money, changeVsYesterdayPct: z.string().nullable(), changeVsLastWeekPct: z.string().nullable() }),
    receipts: z.object({ NS: z.number().int(), NR: z.number().int(), CS: z.number().int(), CR: z.number().int(), PS: z.number().int(), TS: z.number().int(), TR: z.number().int() }),
    averageBasket: money.nullable(),
    margin: z.object({ netSales: money, cogs: money, margin: money, marginPct: z.string().nullable() }),
    salesByHour: z.array(z.object({ hour: z.number().int(), amount: money })),
    paymentsByMethod: z.array(z.object({ methodCd: z.string(), sales: money, refunds: money, net: money })),
    vatByLabel: z.array(z.object({ label: z.string(), taxable: money, tax: money })),
    topItems: z.array(z.object({ itemId: z.string().nullable(), itemCd: z.string().nullable(), name: z.string(), qty: z.string(), amount: money, margin: money })),
    stock: z.object({ lowStock: z.number().int(), outOfStock: z.number().int(), expiringSoon: z.number().int() }),
    vsdc: z.object({ status: z.enum(['OK', 'DEGRADED', 'BLOCKED']), lastOkAt: z.string().nullable(), hoursSinceRraContact: z.number().nullable(), offlineWarning: z.boolean(), salesBlockedReason: z.string().nullable() }).nullable(),
    outbox: z.object({ pending: z.number().int(), failed: z.number().int(), dead: z.number().int() }),
    lastZ: z.object({ reportNo: z.number().int(), at: z.string().datetime() }).nullable(),
    missingZ: z.boolean(),
    receivablesDue: z.object({ count: z.number().int(), amount: money, overdueAmount: money }),
    payablesDue: z.object({ count: z.number().int(), amount: money }),
    attention: z.array(z.object({ code: z.string(), severity: z.enum(['critical', 'warning']), count: z.number().int(), amount: money.optional(), link: z.string() })),
  }),
);
documentRoute({
  method: 'get',
  path: '/api/v1/dashboard/overview',
  tag: 'Dashboard',
  summary: 'Management overview of a branch on one day',
  description:
    'Net sales (NS − NR, VAT included) of the day against yesterday and the same weekday last week, receipts by label, average basket, margin (the margin report of the day), sales by hour, payments by method, VAT by tax label, top 10 items (the PLU report of the day), low / out-of-stock and expiring-batch counts, VSDC status and hours since RRA contact, outbox pending / failed / dead, the last Z report, receivables and payables due within a week, and a "needs attention" list with a link for each item. Signed normal receipts by salesDate; training, copies and proformas never count as sales. Cached 60 s per branch and day; a new signed invoice empties the cache. branchId must be a branch the caller is assigned to.',
  access: DASHBOARD_ACCESS,
  branchScoped: true,
  query: overviewQuerySchema,
  responses: { 200: { description: 'Overview', schema: overviewSchema }, 403: { description: 'BRANCH_FORBIDDEN' } },
});
