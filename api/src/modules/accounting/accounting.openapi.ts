import {
  ACCOUNTING_PERMISSIONS,
  ACCOUNTING_READ_PERMISSIONS,
  ACCOUNT_TYPES,
  JOURNAL_SOURCES,
  createAccountSchema,
  ledgerQuerySchema,
  listEntriesQuerySchema,
  manualEntrySchema,
  savePostingRulesSchema,
  updateAccountSchema,
} from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Accounting';
const idParams = z.object({ id: z.string().uuid() });

const account = registry.register(
  'Account',
  z.object({
    id: z.string().uuid(),
    code: z.string().openapi({ example: '1000' }),
    name: z.string(),
    type: z.enum(ACCOUNT_TYPES),
    parentId: z.string().uuid().nullable(),
    active: z.boolean(),
    isSystem: z.boolean(),
    balance: z.string().openapi({ description: 'Debit minus credit for assets and expenses, credit minus debit for the others' }),
  }),
);
const entryLine = z.object({ id: z.string().uuid(), accountId: z.string().uuid(), accountCode: z.string(), accountName: z.string(), debit: z.string(), credit: z.string(), memo: z.string().nullable() });
const entry = registry.register(
  'GlJournalEntry',
  z.object({
    id: z.string().uuid(),
    entryNo: z.number().int(),
    date: z.string().datetime(),
    sourceType: z.enum(JOURNAL_SOURCES),
    sourceId: z.string().uuid().nullable(),
    memo: z.string().nullable(),
    reversesId: z.string().uuid().nullable(),
    reversedById: z.string().uuid().nullable(),
    postedAt: z.string().datetime(),
    totalDebit: z.string(),
    lines: z.array(entryLine),
  }),
);
const rule = registry.register('PostingRule', z.object({ key: z.string().openapi({ example: 'SALES' }), label: z.string(), accountId: z.string().uuid(), accountCode: z.string(), accountName: z.string() }));

documentRoute({
  method: 'get',
  path: '/api/v1/accounts',
  tag,
  summary: 'Chart of accounts with balances',
  description: 'The default chart is created the first time it is needed. Balances add up every posted entry.',
  access: ACCOUNTING_READ_PERMISSIONS,
  responses: { 200: { description: 'Accounts, by code', schema: z.array(account) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/accounts',
  tag,
  summary: 'Add an account',
  access: ACCOUNTING_PERMISSIONS,
  body: registry.register('CreateAccountRequest', createAccountSchema),
  responses: { 201: { description: 'Created', schema: account }, 404: { description: 'ACCOUNT_NOT_FOUND (parent)' }, 409: { description: 'ACCOUNT_CODE_TAKEN' }, 422: { description: 'ACCOUNT_TYPE_MISMATCH' } },
});
documentRoute({
  method: 'patch',
  path: '/api/v1/accounts/:id',
  tag,
  summary: 'Rename or deactivate an account',
  description: 'Accounts are never deleted. An account a posting rule uses cannot be deactivated.',
  access: ACCOUNTING_PERMISSIONS,
  params: idParams,
  body: registry.register('UpdateAccountRequest', updateAccountSchema),
  responses: { 200: { description: 'Updated', schema: account }, 404: { description: 'ACCOUNT_NOT_FOUND' }, 409: { description: 'ACCOUNT_IN_USE_BY_RULE' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/accounts/:id/ledger',
  tag,
  summary: 'Account ledger with running balance',
  access: ACCOUNTING_READ_PERMISSIONS,
  params: idParams,
  query: ledgerQuerySchema,
  responses: {
    200: { description: 'Opening balance, movements and closing balance', schema: z.object({ account, opening: z.string(), closing: z.string(), rows: z.array(z.object({ entryId: z.string().uuid(), entryNo: z.number().int(), date: z.string().datetime(), sourceType: z.enum(JOURNAL_SOURCES), memo: z.string().nullable(), debit: z.string(), credit: z.string(), balance: z.string() })) }) },
    404: { description: 'ACCOUNT_NOT_FOUND' },
  },
});
documentRoute({
  method: 'get',
  path: '/api/v1/journal-entries',
  tag,
  summary: 'List journal entries',
  access: ACCOUNTING_READ_PERMISSIONS,
  query: listEntriesQuerySchema,
  responses: { 200: { description: 'Entries, newest first', schema: z.object({ data: z.array(entry), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() }) } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/journal-entries/:id',
  tag,
  summary: 'Get a journal entry',
  access: ACCOUNTING_READ_PERMISSIONS,
  params: idParams,
  responses: { 200: { description: 'Entry', schema: entry }, 404: { description: 'ENTRY_NOT_FOUND' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/journal-entries',
  tag,
  summary: 'Post a manual journal entry',
  description: 'Debits must equal credits (refused by the service and by a database trigger). A posted entry never changes: correct it with a reversal.',
  access: ACCOUNTING_PERMISSIONS,
  branchScoped: true,
  body: registry.register('ManualEntryRequest', manualEntrySchema),
  responses: { 201: { description: 'Posted', schema: entry }, 404: { description: 'ACCOUNT_NOT_FOUND' }, 422: { description: 'ENTRY_NOT_BALANCED, LINE_ONE_SIDE, ACCOUNT_INACTIVE or ENTRY_EMPTY' } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/journal-entries/:id/reverse',
  tag,
  summary: 'Reverse a posted entry',
  description: 'Posts a new entry with every debit and credit swapped. An entry is reversed once; a reversal cannot be reversed.',
  access: ACCOUNTING_PERMISSIONS,
  branchScoped: true,
  params: idParams,
  responses: { 201: { description: 'The reversing entry', schema: entry }, 404: { description: 'ENTRY_NOT_FOUND' }, 409: { description: 'ENTRY_ALREADY_REVERSED or ENTRY_IS_REVERSAL' } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/posting-rules',
  tag,
  summary: 'Posting rules',
  description: 'Which account each automatic posting uses (sales, VAT, cost of goods, one per payment method, ...).',
  access: ACCOUNTING_READ_PERMISSIONS,
  responses: { 200: { description: 'Rules', schema: z.array(rule) } },
});
documentRoute({
  method: 'put',
  path: '/api/v1/posting-rules',
  tag,
  summary: 'Change posting rules',
  access: ACCOUNTING_PERMISSIONS,
  body: registry.register('SavePostingRulesRequest', savePostingRulesSchema),
  responses: { 200: { description: 'Rules after the change', schema: z.array(rule) }, 404: { description: 'ACCOUNT_NOT_FOUND' }, 422: { description: 'POSTING_RULE_UNKNOWN or ACCOUNT_INACTIVE' } },
});
