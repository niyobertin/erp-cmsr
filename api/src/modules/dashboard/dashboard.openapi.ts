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
