import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Customer receipts and supplier payments (CMSR-70). Customers need sales.create, suppliers purchases.manage. */
export const PAYMENT_WRITE_PERMISSIONS = [PERMISSIONS.SALES_CREATE, PERMISSIONS.PURCHASES_MANAGE] as const;
export const PAYMENT_READ_PERMISSIONS = [
  PERMISSIONS.SALES_CREATE,
  PERMISSIONS.PURCHASES_MANAGE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;
export const BANK_ACCOUNT_READ_PERMISSIONS = [
  PERMISSIONS.ACCOUNTING_MANAGE,
  PERMISSIONS.SALES_CREATE,
  PERMISSIONS.PURCHASES_MANAGE,
  PERMISSIONS.AUDIT_VIEW,
] as const;
export const BANK_ACCOUNT_WRITE_PERMISSIONS = [PERMISSIONS.ACCOUNTING_MANAGE] as const;

export const PARTY_TYPES = ['CUSTOMER', 'SUPPLIER'] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const money = (message: string) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .refine((value) => /^\d{1,16}(\.\d{1,2})?$/.test(value), message)
    .refine((value) => Number(value) > 0, 'Amount must be greater than 0');

export const paymentAllocationSchema = z
  .object({ documentId: z.string().uuid('Choose a document'), amount: money('Amount with up to 2 decimals') })
  .strict();
export type PaymentAllocationInput = z.input<typeof paymentAllocationSchema>;

/** POST /payments (header Idempotency-Key). */
export const createPaymentSchema = z
  .object({
    partyType: z.enum(PARTY_TYPES),
    partyId: z.string({ required_error: 'Choose who paid' }).uuid('Choose who paid'),
    /** RRA payment type (code class 07). Credit (02) is not a way to pay. */
    methodCd: z.string().trim().regex(/^\d{2}$/, 'Choose a payment method'),
    bankAccountId: z.preprocess(blank, z.string().uuid().optional()),
    amount: money('Amount with up to 2 decimals'),
    /** When the money moved (ISO date or date-time). Defaults to now. */
    paidAt: z.preprocess(blank, z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional()),
    reference: z.preprocess(blank, z.string().trim().max(50).optional()),
    allocations: z.array(paymentAllocationSchema).max(200).default([]),
  })
  .strict();
export type CreatePaymentInput = z.input<typeof createPaymentSchema>;
export type CreatePayment = z.output<typeof createPaymentSchema>;

export const listPaymentsQuerySchema = z.object({
  partyType: z.preprocess(blank, z.enum(PARTY_TYPES).optional()),
  partyId: z.preprocess(blank, z.string().uuid().optional()),
  from: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  to: z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListPaymentsQuery = z.output<typeof listPaymentsQuerySchema>;

export const openDocumentsQuerySchema = z.object({
  partyType: z.enum(PARTY_TYPES),
  partyId: z.string().uuid(),
});
export type OpenDocumentsQuery = z.output<typeof openDocumentsQuerySchema>;

export type PaymentAllocationDto = { documentId: string; reference: string; amount: string };

export type PartyPaymentDto = {
  id: string;
  paymentNo: number;
  branchId: string;
  partyType: PartyType;
  partyId: string;
  partyName: string;
  methodCd: string;
  bankAccountId: string | null;
  bankAccountName: string | null;
  amount: string;
  allocations: PaymentAllocationDto[];
  /** Not allocated to a document: kept as customer credit / supplier advance. */
  unallocated: string;
  paidAt: string;
  reference: string | null;
  createdBy: string;
  createdAt: string;
};

export type PaymentListDto = { data: PartyPaymentDto[]; page: number; pageSize: number; total: number };

/** What can be paid: a credit invoice (customer) or a credit purchase (supplier) with its open balance. */
export type OpenDocumentDto = {
  documentId: string;
  reference: string;
  date: string;
  dueDate: string | null;
  total: string;
  openBalance: string;
  overdue: boolean;
};

export type OpenDocumentsDto = {
  partyType: PartyType;
  partyId: string;
  partyName: string;
  documents: OpenDocumentDto[];
  /** Customer credit / supplier advance already held for this party. */
  credit: string;
};

export const bankAccountSchema = z
  .object({
    name: z.string({ required_error: 'Enter a name' }).trim().min(1, 'Enter a name').max(80),
    bankName: z.string({ required_error: 'Enter the bank' }).trim().min(1, 'Enter the bank').max(80),
    accountId: z.string({ required_error: 'Enter the ledger account' }).trim().min(1, 'Enter the ledger account').max(40),
  })
  .strict();
export type BankAccountInput = z.output<typeof bankAccountSchema>;

export const setBankAccountActiveSchema = z.object({ active: z.boolean() }).strict();

export type BankAccountDto = {
  id: string;
  name: string;
  bankName: string;
  accountId: string;
  active: boolean;
  createdAt: string;
};
