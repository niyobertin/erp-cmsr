import {
  AGEING_BUCKETS,
  EXPENSE_ATTACHMENT_TYPES,
  FINANCE_READ_PERMISSIONS,
  FINANCE_WRITE_PERMISSIONS,
  ageingQuerySchema,
  createExpenseSchema,
  createReconciliationSchema,
  importStatementSchema,
  listExpensesQuerySchema,
  reconciliationQuerySchema,
  saveMatchesSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const idParams = z.object({ id: z.string().uuid() });
const money = z.string().openapi({ example: '1250000.00' });

const bucketMap = z.object(Object.fromEntries(AGEING_BUCKETS.map((key) => [key, money])) as Record<(typeof AGEING_BUCKETS)[number], typeof money>);
const ageing = registry.register(
  'Ageing',
  z.object({
    kind: z.enum(['AR', 'AP']),
    asOf: z.string().openapi({ example: '2026-12-15' }),
    parties: z.array(
      z.object({
        partyId: z.string(),
        name: z.string(),
        buckets: bucketMap,
        total: money,
        credit: money.openapi({ description: 'Customer credit / supplier advance paid in advance' }),
        documents: z.array(z.object({ id: z.string().uuid(), reference: z.string(), dueDate: z.string(), daysPastDue: z.number().int(), bucket: z.enum(AGEING_BUCKETS), openBalance: money })),
      }),
    ),
    totals: bucketMap,
    total: money,
    credits: money,
    net: money.openapi({ description: 'total − credits: what the ledger account should hold' }),
    ledger: z.object({ accountCode: z.string(), accountName: z.string(), balance: money }),
    difference: money.openapi({ description: 'ledger − net; 0.00 when ageing and ledger agree' }),
    reconciled: z.boolean(),
  }),
);
for (const [kind, path, what, ledgerAccount] of [['AR', '/api/v1/ar/ageing', 'receivables', 'receivable'], ['AP', '/api/v1/ap/ageing', 'payables', 'payable']] as const) {
  documentRoute({
    method: 'get',
    path,
    tag: 'Finance',
    summary: `Ageing of ${what}`,
    description: `Open ${kind === 'AR' ? 'credit invoices' : 'credit purchases'} per ${kind === 'AR' ? 'customer' : 'supplier'}, bucketed by days past the due date (not yet due, 0–30, 31–60, 61–90, over 90). Open balances are the balances now; asOf moves the day the days are counted to. The total less credits is compared with the ${ledgerAccount} ledger account and a difference is flagged. format=csv|xls|pdf downloads the same table (audited as EXPORT).`,
    access: FINANCE_READ_PERMISSIONS,
    query: ageingQuerySchema,
    responses: { 200: { description: 'Ageing report (or a file for format csv/xls/pdf)', schema: ageing } },
  });
}

const expense = registry.register(
  'Expense',
  z.object({
    id: z.string().uuid(),
    expenseNo: z.string().openapi({ example: 'EXP-0007' }),
    accountId: z.string().uuid().nullable(),
    accountCode: z.string().nullable(),
    accountName: z.string().nullable(),
    amount: money,
    methodCd: z.string(),
    bankAccountId: z.string().uuid().nullable(),
    bankAccountName: z.string().nullable(),
    payee: z.string().nullable(),
    description: z.string(),
    spentAt: z.string().datetime(),
    attachment: z.object({ name: z.string(), mime: z.string(), size: z.number().int() }).nullable(),
    createdBy: z.string().nullable(),
  }),
);
documentRoute({
  method: 'get',
  path: '/api/v1/expenses',
  tag: 'Finance',
  summary: 'List expenses',
  access: FINANCE_READ_PERMISSIONS,
  query: listExpensesQuerySchema,
  responses: { 200: { description: 'Expenses, newest first, with the sum of the filtered list', schema: z.object({ data: z.array(expense), total: z.number().int(), page: z.number().int(), pageSize: z.number().int(), sum: money }) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/expenses',
  tag: 'Finance',
  summary: 'Record an expense',
  description: 'An expense paid at once (never on credit). In one transaction it posts Dr the expense account / Cr cash or the bank account. VAT on supplies from EBM suppliers is recorded through purchases, not here.',
  access: FINANCE_WRITE_PERMISSIONS,
  branchScoped: true,
  body: registry.register('CreateExpenseRequest', createExpenseSchema),
  responses: { 201: { description: 'Recorded', schema: expense }, 404: { description: 'ACCOUNT_NOT_FOUND or BANK_ACCOUNT_NOT_FOUND' }, 422: { description: 'ACCOUNT_NOT_EXPENSE, ACCOUNT_INACTIVE or PAYMENT_METHOD_INVALID' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/expenses/:id',
  tag: 'Finance',
  summary: 'Get an expense',
  access: FINANCE_READ_PERMISSIONS,
  params: idParams,
  responses: { 200: { description: 'Expense', schema: expense }, 404: { description: 'EXPENSE_NOT_FOUND' } },
});
documentRoute({
  method: 'put',
  path: '/api/v1/expenses/:id/attachment',
  tag: 'Finance',
  summary: 'Attach a receipt scan',
  description: `The raw file as the request body with its Content-Type (${EXPENSE_ATTACHMENT_TYPES.join(', ')}), up to 5 MB; the file name in the x-file-name header. Stored on the server volume with its SHA-256; replacing it is audited.`,
  access: FINANCE_WRITE_PERMISSIONS,
  params: idParams,
  responses: { 200: { description: 'Expense with its attachment', schema: expense }, 404: { description: 'EXPENSE_NOT_FOUND' }, 413: { description: 'ATTACHMENT_TOO_LARGE' }, 415: { description: 'ATTACHMENT_TYPE_NOT_ALLOWED' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/expenses/:id/attachment',
  tag: 'Finance',
  summary: 'Download the receipt scan',
  access: FINANCE_READ_PERMISSIONS,
  params: idParams,
  responses: { 200: { description: 'The file' }, 404: { description: 'ATTACHMENT_NOT_FOUND' } },
});

const recHeader = z.object({
  id: z.string().uuid(),
  bankAccountId: z.string().uuid(),
  bankAccountName: z.string(),
  ledgerAccountCode: z.string(),
  statementDate: z.string(),
  statementBalance: money,
  status: z.enum(['OPEN', 'CLOSED']),
  createdAt: z.string().datetime(),
  closedAt: z.string().datetime().nullable(),
  clearedBalance: money,
  difference: money.openapi({ description: 'statementBalance − clearedBalance; a statement closes at 0.00' }),
  lineCount: z.number().int(),
  matchedCount: z.number().int(),
});
const rec = registry.register('BankReconciliation', recHeader);
const recDetail = registry.register(
  'BankReconciliationDetail',
  recHeader.extend({
    statementLines: z.array(z.object({ id: z.string().uuid(), date: z.string(), ref: z.string(), amount: money, journalLineId: z.string().uuid().nullable(), suggestedJournalLineId: z.string().uuid().nullable() })),
    ledgerLines: z.array(z.object({ id: z.string().uuid(), date: z.string(), entryNo: z.number().int(), memo: z.string().nullable(), amount: money, matchedStatementLineId: z.string().uuid().nullable() })),
  }),
);
documentRoute({
  method: 'get',
  path: '/api/v1/bank/reconciliations',
  tag: 'Finance',
  summary: 'List bank reconciliations',
  access: FINANCE_READ_PERMISSIONS,
  responses: { 200: { description: 'Newest statement first', schema: z.array(rec) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/bank/reconciliations',
  tag: 'Finance',
  summary: 'Start a bank reconciliation',
  description: 'The bank account must point at an account of the chart (BankAccount.accountId = account code). One open reconciliation per bank account.',
  access: FINANCE_WRITE_PERMISSIONS,
  body: registry.register('CreateReconciliationRequest', createReconciliationSchema),
  responses: { 201: { description: 'Started', schema: rec }, 404: { description: 'BANK_ACCOUNT_NOT_FOUND' }, 409: { description: 'RECONCILIATION_ALREADY_OPEN' }, 422: { description: 'BANK_LEDGER_ACCOUNT_MISSING' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/bank/reconciliations/:id',
  tag: 'Finance',
  summary: 'Reconciliation with statement lines, ledger lines and match suggestions',
  description: 'A suggestion pairs an unmatched statement line with a free ledger line of the same amount within windowDays (default 5) of its date.',
  access: FINANCE_READ_PERMISSIONS,
  params: idParams,
  query: reconciliationQuerySchema,
  responses: { 200: { description: 'Detail', schema: recDetail }, 404: { description: 'RECONCILIATION_NOT_FOUND' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/bank/reconciliations/:id/statement-lines',
  tag: 'Finance',
  summary: 'Import statement lines from CSV',
  description: 'Body { csv }: lines "date,reference,amount" (yyyy-mm-dd or dd/mm/yyyy; money in positive, out negative); a header row is skipped; lines already imported are ignored.',
  access: FINANCE_WRITE_PERMISSIONS,
  params: idParams,
  body: registry.register('ImportStatementRequest', importStatementSchema),
  responses: { 201: { description: 'Counts', schema: z.object({ imported: z.number().int(), skipped: z.number().int() }) }, 409: { description: 'RECONCILIATION_CLOSED' }, 422: { description: 'STATEMENT_CSV_INVALID, STATEMENT_CSV_EMPTY or STATEMENT_CSV_TOO_LARGE' } },
});
documentRoute({
  method: 'put',
  path: '/api/v1/bank/reconciliations/:id/matches',
  tag: 'Finance',
  summary: 'Match statement lines to ledger lines',
  description: 'journalLineId null removes a match. Amounts must be equal; a ledger line is reconciled once, ever.',
  access: FINANCE_WRITE_PERMISSIONS,
  params: idParams,
  body: registry.register('SaveMatchesRequest', saveMatchesSchema),
  responses: { 200: { description: 'Detail after the change', schema: recDetail }, 404: { description: 'STATEMENT_LINE_NOT_FOUND or LEDGER_LINE_NOT_FOUND' }, 409: { description: 'RECONCILIATION_CLOSED or LEDGER_LINE_ALREADY_RECONCILED' }, 422: { description: 'MATCH_AMOUNT_DIFFERS or LEDGER_LINE_MATCHED_TWICE' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/bank/reconciliations/:id/close',
  tag: 'Finance',
  summary: 'Close a reconciliation',
  description: 'Allowed only when the difference is 0.00. A closed reconciliation never changes (database guard).',
  access: FINANCE_WRITE_PERMISSIONS,
  params: idParams,
  responses: { 200: { description: 'Closed', schema: rec }, 409: { description: 'RECONCILIATION_CLOSED' }, 422: { description: 'RECONCILIATION_DIFFERENCE' } },
});
