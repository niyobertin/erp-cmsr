import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** CMSR-71: the double-entry ledger. Reading and writing both need accounting.manage (auditors read through audit.view). */
export const ACCOUNTING_PERMISSIONS = [PERMISSIONS.ACCOUNTING_MANAGE] as const;
export const ACCOUNTING_READ_PERMISSIONS = [PERMISSIONS.ACCOUNTING_MANAGE, PERMISSIONS.AUDIT_VIEW] as const;

export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export type AccountTypeName = (typeof ACCOUNT_TYPES)[number];
export const JOURNAL_SOURCES = ['SALE', 'REFUND', 'PURCHASE', 'IMPORT', 'STOCK', 'CASH', 'PAYMENT', 'PAYROLL', 'EXPENSE', 'MANUAL'] as const;
export type JournalSourceName = (typeof JOURNAL_SOURCES)[number];

/** The default chart. Posting rules refer to these codes; system accounts keep their code and type. */
export const DEFAULT_ACCOUNTS: readonly { code: string; name: string; type: AccountTypeName; parent?: string }[] = [
  { code: '1000', name: 'Cash', type: 'ASSET' },
  { code: '1100', name: 'Bank and mobile money', type: 'ASSET' },
  { code: '1200', name: 'Accounts receivable', type: 'ASSET' },
  { code: '1300', name: 'Inventory', type: 'ASSET' },
  { code: '1400', name: 'VAT receivable', type: 'ASSET' },
  { code: '2000', name: 'Accounts payable', type: 'LIABILITY' },
  { code: '2100', name: 'VAT payable', type: 'LIABILITY' },
  { code: '2200', name: 'Customs and import duties payable', type: 'LIABILITY' },
  { code: '2300', name: 'PAYE payable', type: 'LIABILITY' },
  { code: '2310', name: 'RSSB contributions payable', type: 'LIABILITY' },
  { code: '2320', name: 'Other payroll deductions payable', type: 'LIABILITY' },
  { code: '2330', name: 'Net salaries payable', type: 'LIABILITY' },
  { code: '3000', name: 'Owner equity', type: 'EQUITY' },
  { code: '4000', name: 'Sales', type: 'INCOME' },
  { code: '5000', name: 'Cost of goods sold', type: 'EXPENSE' },
  { code: '6000', name: 'Operating expenses', type: 'EXPENSE' },
  { code: '6100', name: 'Stock shrinkage', type: 'EXPENSE', parent: '6000' },
  { code: '6200', name: 'Cash withdrawals and petty cash', type: 'EXPENSE', parent: '6000' },
  { code: '6300', name: 'Salaries and wages', type: 'EXPENSE', parent: '6000' },
  { code: '6310', name: 'Employer contributions', type: 'EXPENSE', parent: '6000' },
];

/** What each posting rule is for, and the account it points at until someone changes it in Settings. */
export const POSTING_RULES: readonly { key: string; label: string; defaultCode: string }[] = [
  { key: 'SALES', label: 'Sales income', defaultCode: '4000' },
  { key: 'VAT_PAYABLE', label: 'VAT collected on sales', defaultCode: '2100' },
  { key: 'VAT_RECEIVABLE', label: 'VAT paid on purchases', defaultCode: '1400' },
  { key: 'COGS', label: 'Cost of goods sold', defaultCode: '5000' },
  { key: 'INVENTORY', label: 'Inventory', defaultCode: '1300' },
  { key: 'RECEIVABLE', label: 'Accounts receivable (credit sales)', defaultCode: '1200' },
  { key: 'PAYABLE', label: 'Accounts payable (credit purchases)', defaultCode: '2000' },
  { key: 'CUSTOMS_PAYABLE', label: 'Import duties payable', defaultCode: '2200' },
  { key: 'EXPENSE_DEFAULT', label: 'Expenses entered without an account', defaultCode: '6000' },
  { key: 'SHRINKAGE', label: 'Stock lost, damaged or discarded', defaultCode: '6100' },
  { key: 'CASH_IN_COUNTER', label: 'Cash put in the till (other side)', defaultCode: '3000' },
  { key: 'CASH_OUT_COUNTER', label: 'Cash taken out of the till (other side)', defaultCode: '6200' },
  { key: 'SALARY_EXPENSE', label: 'Gross salaries', defaultCode: '6300' },
  { key: 'EMPLOYER_CONTRIB_EXPENSE', label: 'Employer contributions (RSSB)', defaultCode: '6310' },
  { key: 'PAYE_PAYABLE', label: 'PAYE withheld', defaultCode: '2300' },
  { key: 'RSSB_PAYABLE', label: 'RSSB contributions (employee and employer)', defaultCode: '2310' },
  { key: 'OTHER_DEDUCTIONS_PAYABLE', label: 'Other payroll deductions (CBHI and others)', defaultCode: '2320' },
  { key: 'NET_SALARY_PAYABLE', label: 'Net salaries owed to staff', defaultCode: '2330' },
  { key: 'METHOD_01', label: 'Payment method CASH', defaultCode: '1000' },
  { key: 'METHOD_02', label: 'Payment method CREDIT', defaultCode: '1200' },
  { key: 'METHOD_03', label: 'Payment method CASH/CREDIT', defaultCode: '1000' },
  { key: 'METHOD_04', label: 'Payment method BANK CHECK', defaultCode: '1100' },
  { key: 'METHOD_05', label: 'Payment method DEBIT & CREDIT CARD', defaultCode: '1100' },
  { key: 'METHOD_06', label: 'Payment method MOBILE MONEY', defaultCode: '1100' },
  { key: 'METHOD_07', label: 'Payment method OTHER', defaultCode: '1000' },
];

export const accountCodeSchema = z.string().trim().regex(/^\d{4,10}$/, 'Use 4 to 10 digits');
export const createAccountSchema = z.object({
  code: accountCodeSchema,
  name: z.string().trim().min(2).max(120),
  type: z.enum(ACCOUNT_TYPES),
  parentId: z.string().uuid().nullable().optional(),
});
export type CreateAccount = z.output<typeof createAccountSchema>;
export const updateAccountSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  active: z.boolean().optional(),
});
export type UpdateAccount = z.output<typeof updateAccountSchema>;

const amount = z.coerce.number().min(0).max(999_999_999_999.99);
export const manualEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd'),
  memo: z.string().trim().min(3).max(300),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        debit: amount.default(0),
        credit: amount.default(0),
        memo: z.string().trim().max(200).optional(),
      }),
    )
    .min(2)
    .max(100),
});
export type ManualEntry = z.output<typeof manualEntrySchema>;

export const listEntriesQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sourceType: z.enum(JOURNAL_SOURCES).optional(),
  accountId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListEntriesQuery = z.output<typeof listEntriesQuerySchema>;

export const ledgerQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type LedgerQuery = z.output<typeof ledgerQuerySchema>;

export const savePostingRulesSchema = z.object({
  rules: z.array(z.object({ key: z.string().max(40), accountId: z.string().uuid() })).min(1).max(40),
});
export type SavePostingRules = z.output<typeof savePostingRulesSchema>;

export type AccountDto = {
  id: string;
  code: string;
  name: string;
  type: AccountTypeName;
  parentId: string | null;
  active: boolean;
  isSystem: boolean;
  /** Debit minus credit for assets and expenses, credit minus debit for the others; 2 decimals. */
  balance: string;
};
export type GlLineDto = { id: string; accountId: string; accountCode: string; accountName: string; debit: string; credit: string; memo: string | null };
export type GlEntryDto = {
  id: string;
  entryNo: number;
  date: string;
  sourceType: JournalSourceName;
  sourceId: string | null;
  memo: string | null;
  reversesId: string | null;
  reversedById: string | null;
  postedAt: string;
  totalDebit: string;
  lines: GlLineDto[];
};
export type GlEntryListDto = { data: GlEntryDto[]; total: number; page: number; pageSize: number };
export type LedgerRowDto = { entryId: string; entryNo: number; date: string; sourceType: JournalSourceName; memo: string | null; debit: string; credit: string; balance: string };
export type LedgerDto = { account: AccountDto; opening: string; rows: LedgerRowDto[]; closing: string };
export type PostingRuleDto = { key: string; label: string; accountId: string; accountCode: string; accountName: string };
