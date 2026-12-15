import { z } from 'zod';
import { ACCOUNTING_READ_PERMISSIONS } from './accounting.js';
import { PERMISSIONS } from './permissions.js';

/** CMSR-72: ageing, expenses and bank reconciliation. Reads also open for reports.all; writes need accounting.manage. */
export const FINANCE_READ_PERMISSIONS = [...ACCOUNTING_READ_PERMISSIONS, PERMISSIONS.REPORTS_ALL] as const;
export const FINANCE_WRITE_PERMISSIONS = [PERMISSIONS.ACCOUNTING_MANAGE] as const;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd');

/* ---------- Ageing ---------- */
export const AGEING_BUCKETS = ['current', 'd0_30', 'd31_60', 'd61_90', 'd90plus'] as const;
export type AgeingBucket = (typeof AGEING_BUCKETS)[number];
export const AGEING_LABELS: Record<AgeingBucket, string> = {
  current: 'Not yet due',
  d0_30: '0–30 days',
  d31_60: '31–60 days',
  d61_90: '61–90 days',
  d90plus: 'Over 90 days',
};
export const ageingQuerySchema = z.object({
  asOf: day.optional(),
  format: z.enum(['json', 'csv', 'xls', 'pdf']).default('json'),
});
export type AgeingQuery = z.output<typeof ageingQuerySchema>;

export type AgeingDocumentDto = { id: string; reference: string; dueDate: string; daysPastDue: number; bucket: AgeingBucket; openBalance: string };
export type AgeingPartyDto = {
  partyId: string;
  name: string;
  buckets: Record<AgeingBucket, string>;
  total: string;
  /** Money paid in advance (customer credit / supplier advance); it lowers what is owed. */
  credit: string;
  documents: AgeingDocumentDto[];
};
export type AgeingDto = {
  kind: 'AR' | 'AP';
  asOf: string;
  parties: AgeingPartyDto[];
  totals: Record<AgeingBucket, string>;
  /** Σ of the open documents. */
  total: string;
  credits: string;
  /** total − credits: what the ledger account should hold. */
  net: string;
  ledger: { accountCode: string; accountName: string; balance: string };
  /** ledger − net. Zero when the ageing and the ledger agree. */
  difference: string;
  reconciled: boolean;
};

/* ---------- Expenses ---------- */
export const EXPENSE_METHODS = ['01', '03', '04', '05', '06', '07'] as const;
export const EXPENSE_ATTACHMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const EXPENSE_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

export const createExpenseSchema = z.object({
  accountId: z.string().uuid('Choose the expense account'),
  amount: z.coerce.number().positive('Enter an amount above zero').max(999_999_999_999.99),
  methodCd: z.enum(EXPENSE_METHODS, { errorMap: () => ({ message: 'Choose how it was paid' }) }),
  bankAccountId: z.string().uuid().nullable().optional(),
  payee: z.string().trim().max(120).optional(),
  paidAt: day.optional(),
  description: z.string().trim().min(3, 'Say what it was for').max(300),
});
export type CreateExpense = z.output<typeof createExpenseSchema>;

export const listExpensesQuerySchema = z.object({
  from: day.optional(),
  to: day.optional(),
  accountId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListExpensesQuery = z.output<typeof listExpensesQuerySchema>;

export type ExpenseDto = {
  id: string;
  expenseNo: string;
  accountId: string | null;
  accountCode: string | null;
  accountName: string | null;
  amount: string;
  methodCd: string;
  bankAccountId: string | null;
  bankAccountName: string | null;
  payee: string | null;
  description: string;
  spentAt: string;
  attachment: { name: string; mime: string; size: number } | null;
  createdBy: string | null;
};
export type ExpenseListDto = { data: ExpenseDto[]; total: number; page: number; pageSize: number; sum: string };

/* ---------- Bank reconciliation ---------- */
export const createReconciliationSchema = z.object({
  bankAccountId: z.string().uuid('Choose the bank account'),
  statementDate: day,
  statementBalance: z.coerce.number().min(-999_999_999_999.99).max(999_999_999_999.99),
});
export type CreateReconciliation = z.output<typeof createReconciliationSchema>;
export const importStatementSchema = z.object({ csv: z.string().min(1, 'Paste or choose the statement file').max(1_000_000) });
export type ImportStatement = z.output<typeof importStatementSchema>;
export const saveMatchesSchema = z.object({
  matches: z.array(z.object({ statementLineId: z.string().uuid(), journalLineId: z.string().uuid().nullable() })).min(1).max(2000),
});
export type SaveMatches = z.output<typeof saveMatchesSchema>;
export const reconciliationQuerySchema = z.object({ windowDays: z.coerce.number().int().min(0).max(31).default(5) });
export type ReconciliationQuery = z.output<typeof reconciliationQuerySchema>;

export type ReconciliationDto = {
  id: string;
  bankAccountId: string;
  bankAccountName: string;
  ledgerAccountCode: string;
  statementDate: string;
  statementBalance: string;
  status: 'OPEN' | 'CLOSED';
  createdAt: string;
  closedAt: string | null;
  /** Book balance of everything reconciled so far (earlier closed statements + the matches of this one). */
  clearedBalance: string;
  /** statementBalance − clearedBalance. A statement closes at 0.00. */
  difference: string;
  lineCount: number;
  matchedCount: number;
};
export type BankStatementLineDto = { id: string; date: string; ref: string; amount: string; journalLineId: string | null; suggestedJournalLineId: string | null };
export type LedgerLineDto = { id: string; date: string; entryNo: number; memo: string | null; amount: string; matchedStatementLineId: string | null };
export type ReconciliationDetailDto = ReconciliationDto & { statementLines: BankStatementLineDto[]; ledgerLines: LedgerLineDto[] };
