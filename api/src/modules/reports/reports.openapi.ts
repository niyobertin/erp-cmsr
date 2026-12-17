import { DETAILED_REPORT_KINDS, DETAILED_REPORT_PERMISSIONS, REPORT_FORMATS, pluGroupings, XZ_READ_PERMISSIONS, XZ_WRITE_PERMISSIONS, listZReportsQuerySchema, xzFormatQuerySchema, xReportQuerySchema } from '@cmsr/shared';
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

/* ---------- X and Z reports (CMSR-76) ---------- */
const amt = z.string().openapi({ example: '125000.00', description: 'RWF, 2 decimals (string)' });
const pair = z.object({ label: z.string(), sales: amt, refunds: amt });
const xzData = registry.register(
  'XZReportData',
  z.object({
    tradeName: z.string(),
    tin: z.string(),
    reportType: z.enum(['X', 'Z']),
    reportNo: z.number().int().optional().openapi({ description: 'Z only: the rptNo printed on the receipts of the period' }),
    generatedAt: z.string().datetime(),
    periodFrom: z.string().datetime(),
    periodTo: z.string().datetime(),
    cisDesignation: z.string(),
    mrc: z.string(),
    nsTotal: amt,
    nsTotalByGroup: z.record(amt),
    nsCount: z.number().int(),
    nrTotal: amt,
    nrCount: z.number().int(),
    taxableByRate: z.array(pair),
    taxByRate: z.array(pair),
    openingDeposit: amt,
    itemsSold: z.string(),
    copies: z.object({ count: z.number().int(), amount: amt }).openapi({ description: 'CS + CR' }),
    training: z.object({ count: z.number().int(), amount: amt }).openapi({ description: 'TS + TR' }),
    proforma: z.object({ count: z.number().int(), amount: amt }).openapi({ description: 'PS' }),
    paymentsByMethod: z.array(z.object({ methodCd: z.string(), sales: amt, refunds: amt })),
    discounts: amt,
    otherReductions: amt,
    incompleteSales: z.number().int(),
  }),
);
const zSchema = registry.register(
  'ZReport',
  z.object({ id: z.string().uuid(), reportNo: z.number().int(), periodFrom: z.string().datetime(), periodTo: z.string().datetime(), createdAt: z.string().datetime(), createdBy: z.string(), data: xzData, printedText: z.string() }),
);
const xSchema = registry.register('XReport', z.object({ data: xzData, printedText: z.string() }));

documentRoute({
  method: 'get',
  path: '/api/v1/reports/x',
  tag: 'Reports',
  summary: 'X report: since the last Z, or for chosen days',
  description: 'Changes nothing and resets nothing. from/to (Kigali days) limit it to the receipts signed on those days. printedText is the fixed-width text for the receipt printer. format=pdf downloads the report on RRA\'s template (audited as EXPORT).',
  access: XZ_READ_PERMISSIONS,
  branchScoped: true,
  query: xReportQuerySchema.innerType(),
  responses: { 200: { description: 'X report (or the PDF)', schema: xSchema }, 423: { description: 'DEVICE_NOT_INITIALIZED' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/reports/x/print',
  tag: 'Reports',
  summary: 'Print an X report (written to the electronic journal)',
  access: XZ_WRITE_PERMISSIONS,
  branchScoped: true,
  query: xReportQuerySchema.innerType(),
  responses: { 200: { description: 'X report', schema: xSchema }, 423: { description: 'DEVICE_NOT_INITIALIZED' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/reports/z',
  tag: 'Reports',
  summary: 'Close the day with a numbered Z report',
  description:
    'Covers everything since the previous Z (a skipped day is included, CIS 20). The report number is the rptNo of the receipts of the period. Stored immutably and written to the electronic journal in the same transaction.',
  access: XZ_WRITE_PERMISSIONS,
  branchScoped: true,
  responses: { 201: { description: 'Z report', schema: zSchema }, 423: { description: 'DEVICE_NOT_INITIALIZED' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/reports/z',
  tag: 'Reports',
  summary: 'Z reports of the branch, newest first',
  access: XZ_READ_PERMISSIONS,
  branchScoped: true,
  query: listZReportsQuerySchema.innerType(),
  responses: { 200: { description: 'Page of Z reports', schema: z.object({ data: z.array(zSchema), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/reports/z/:no',
  tag: 'Reports',
  summary: 'One Z report by its number',
  description: 'format=pdf downloads the report on RRA\'s template (audited as EXPORT).',
  access: XZ_READ_PERMISSIONS,
  branchScoped: true,
  params: z.object({ no: z.coerce.number().int().min(1).openapi({ description: 'Report number (rptNo)' }) }),
  query: xzFormatQuerySchema,
  responses: { 200: { description: 'Z report (or the PDF)', schema: zSchema }, 404: { description: 'Z_REPORT_NOT_FOUND' } },
});

/* ---------- PLU report (CMSR-77) ---------- */
documentRoute({
  method: 'get',
  path: '/api/v1/reports/plu',
  tag: 'Reports',
  summary: 'PLU report: quantity and amount sold per item or category',
  description:
    'Signed normal sales net of normal refunds for the Kigali days from..to (inclusive): item code, name, current unit price, tax rate, quantity sold / refunded / net, VAT-inclusive amount and the stock left in the branch now. Training, proforma and copy receipts are excluded.',
  access: XZ_READ_PERMISSIONS,
  branchScoped: true,
  query: z.object({
    from: z.string().openapi({ example: '2026-12-01' }),
    to: z.string().openapi({ example: '2026-12-31' }),
    groupBy: z.enum(pluGroupings).optional(),
    categoryId: z.string().uuid().optional(),
    format: z.enum(['json', 'pdf']).optional().openapi({ description: 'pdf downloads the report on RRA\'s template (audited as EXPORT)' }),
  }),
  responses: {
    200: {
      description: 'PLU report',
      schema: z.object({
        from: z.string(),
        to: z.string(),
        groupBy: z.enum(pluGroupings),
        rows: z.array(
          z.object({
            key: z.string().nullable(),
            itemCd: z.string().nullable(),
            name: z.string(),
            categoryName: z.string().nullable(),
            unitPrice: z.string().nullable(),
            taxTyCd: z.string().nullable(),
            taxRate: z.string().nullable(),
            qtySold: z.string(),
            qtyRefunded: z.string(),
            netQty: z.string(),
            amount: z.string(),
            remainingStock: z.string().nullable(),
          }),
        ),
        totals: z.object({ qtySold: z.string(), qtyRefunded: z.string(), netQty: z.string(), amount: z.string() }),
      }),
    },
  },
});

/* ---------- Detailed reports (CMSR-78) ---------- */
documentRoute({
  method: 'get',
  path: '/api/v1/reports/detailed/:kind',
  tag: 'Reports',
  summary: 'Detailed sales, purchases, stock, items, imports or VAT report',
  description:
    'kind = sales | purchases | stock | items | imports | vat. One table shape (columns, rows, totals). Refunds and returns are negative, so totals are net. VAT = output VAT of signed normal sales less refunds, input VAT of approved purchases less returns, per day or month. format=csv|xls|pdf downloads the same table (and is audited as EXPORT); for kinds sales, purchases and imports the PDF is RRA\'s own template (buyer, items, foreign-currency amounts). from/to are Kigali days (default: the last 30 days).',
  access: DETAILED_REPORT_PERMISSIONS,
  branchScoped: true,
  params: z.object({ kind: z.enum(DETAILED_REPORT_KINDS) }),
  query: z.object({
    from: z.string().optional(),
    to: z.string().optional(),
    format: z.enum(REPORT_FORMATS).optional(),
    salesType: z.enum(['NORMAL', 'COPY', 'TRAINING', 'PROFORMA']).optional(),
    q: z.string().optional(),
    paymentTypeCd: z.string().optional(),
    itemId: z.string().uuid().optional(),
    sarTyCd: z.string().optional(),
    categoryId: z.string().uuid().optional(),
    active: z.enum(['true', 'false']).optional(),
    statusCd: z.string().optional(),
    groupBy: z.enum(['day', 'month']).optional(),
  }),
  responses: {
    200: {
      description: 'Table (JSON) or the file',
      schema: z.object({
        kind: z.enum(DETAILED_REPORT_KINDS),
        title: z.string(),
        from: z.string().nullable(),
        to: z.string().nullable(),
        columns: z.array(z.object({ key: z.string(), label: z.string(), align: z.enum(['left', 'right']) })),
        rows: z.array(z.record(z.union([z.string(), z.number(), z.null()]))),
        totals: z.record(z.union([z.string(), z.number(), z.null()])).nullable(),
        truncated: z.boolean(),
      }),
    },
  },
});
