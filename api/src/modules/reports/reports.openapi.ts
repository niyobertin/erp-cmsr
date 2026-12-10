import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';
import { REPORT_ACCESS } from './reports.routes.js';

const money = (example: string) => z.string().openapi({ example, description: 'RWF with 2 decimals (string)' });

const valuationSchema = registry.register(
  'StockValuation',
  z.object({
    asOf: z.string().nullable().openapi({ example: null, description: 'Kigali calendar day, or null for live balances' }),
    rows: z.array(
      z.object({
        itemId: z.string().uuid(),
        itemCd: z.string().openapi({ example: 'RW2NTU0000001' }),
        name: z.string(),
        categoryId: z.string().uuid().nullable(),
        categoryName: z.string().nullable(),
        warehouseId: z.string().uuid(),
        warehouseName: z.string(),
        qty: z.string().openapi({ example: '12.000' }),
        avgCost: money('850.00'),
        value: money('10200.00'),
      }),
    ),
    totalValue: money('10200.00'),
  }),
);

const marginSchema = registry.register(
  'MarginReport',
  z.object({
    from: z.string().openapi({ example: '2026-12-01' }),
    to: z.string().openapi({ example: '2026-12-31' }),
    groupBy: z.enum(['item', 'category']),
    rows: z.array(
      z.object({
        key: z.string().nullable(),
        label: z.string(),
        itemCd: z.string().nullable(),
        qty: z.string(),
        netSales: money('100000.00'),
        cogs: money('62000.00'),
        margin: money('38000.00'),
        marginPct: z.string().nullable().openapi({ example: '38.00' }),
      }),
    ),
    totals: z.object({ netSales: money('100000.00'), cogs: money('62000.00'), margin: money('38000.00'), marginPct: z.string().nullable() }),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/reports/stock-valuation',
  tag: 'Reports',
  summary: 'Stock valuation at weighted-average cost',
  description:
    'Σ qty × avgCost per item and warehouse of the active branch. Without `asOf` (or for today) it reads the live balances; for a past Kigali day it reads the last ledger line of each item up to the end of that day (balance and average cost after that line).',
  access: REPORT_ACCESS,
  branchScoped: true,
  query: z.object({
    warehouseId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    asOf: z.string().optional().openapi({ example: '2026-11-30' }),
  }),
  responses: { 200: { description: 'Valuation', schema: valuationSchema } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/reports/margin',
  tag: 'Reports',
  summary: 'Gross margin by item or category',
  description:
    'Net sales (excluding VAT) minus cost of goods sold (weighted-average cost stored on each sale line), for signed normal sales net of normal refunds. Training, proforma and copy receipts are excluded. `from`/`to` are Kigali calendar days, inclusive.',
  access: REPORT_ACCESS,
  branchScoped: true,
  query: z.object({
    from: z.string().openapi({ example: '2026-12-01' }),
    to: z.string().openapi({ example: '2026-12-31' }),
    groupBy: z.enum(['item', 'category']).optional(),
  }),
  responses: { 200: { description: 'Margin report', schema: marginSchema } },
});
