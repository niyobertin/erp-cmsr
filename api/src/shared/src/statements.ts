import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Customer statement and credit summary (CMSR-40). Read by sellers, reports and the Auditor. */
export const STATEMENT_READ_PERMISSIONS = [
  PERMISSIONS.SALES_CREATE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in YYYY-MM-DD format');
const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** GET /customers/:id/statement and .pdf — both dates optional (default: the last 90 days). */
export const statementQuerySchema = z.object({
  from: z.preprocess(blank, day.optional()),
  to: z.preprocess(blank, day.optional()),
});
export type StatementQuery = z.output<typeof statementQuerySchema>;

/** GET /customers/:id/credit — what a customer may still buy on credit. Decimal strings, 2 decimals. */
export type CustomerCreditDto = {
  customerId: string;
  /** Credit limit; "0.00" means no credit is allowed. */
  limit: string;
  /** Σ openBalance of the customer's approved credit invoices. */
  outstanding: string;
  /** max(limit − outstanding, 0). */
  available: string;
  paymentTermDays: number;
};

export type StatementLineKind = 'INVOICE' | 'REFUND' | 'PAYMENT';

export type StatementLineDto = {
  date: string;
  kind: StatementLineKind;
  /** Document label and number, e.g. "NS 12" or "NR 15". */
  reference: string;
  invoiceId: string | null;
  description: string;
  /** Increases what the customer owes (the credit part of an invoice). "0.00" otherwise. */
  debit: string;
  /** Reduces what the customer owes (a refund of a credit sale, or a payment received). */
  credit: string;
  /** Running balance after this line. */
  balance: string;
};

export type StatementDto = {
  customer: { id: string; custNo: string; name: string; tin: string | null; paymentTermDays: number; creditLimit: string };
  company: { tradeName: string; tin: string; address: string };
  from: string;
  to: string;
  openingBalance: string;
  lines: StatementLineDto[];
  totalDebit: string;
  totalCredit: string;
  closingBalance: string;
};

/** POST /auth/override — a manager allows ONE credit sale above the limit (CMSR-40). */
export const overrideRequestSchema = z
  .object({
    managerUsername: z.string().trim().min(1, 'Enter the manager username').max(100),
    pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4-6 digits'),
    reason: z.string().trim().min(5, 'Enter the reason (at least 5 characters)').max(400),
    /** The customer the override is for; the token then only works for this customer. */
    customerId: z.preprocess(blank, z.string().uuid().optional()),
  })
  .strict();
export type OverrideRequest = z.output<typeof overrideRequestSchema>;

export const OVERRIDE_TOKEN_TTL_MINUTES = 5;

export type OverrideTokenDto = {
  overrideToken: string;
  expiresAt: string;
  managerName: string;
};

/** `details` of a 422 CREDIT_LIMIT_EXCEEDED. Decimal strings, 2 decimals. */
export type CreditLimitExceededDetails = {
  customerId: string;
  limit: string;
  outstanding: string;
  creditAmount: string;
  available: string;
  /** True when the limit is 0: this customer may not buy on credit at all. */
  noCredit: boolean;
};

/** Supplier statement (CMSR-42): read by purchasing, reports and the Auditor. */
export const SUPPLIER_STATEMENT_PERMISSIONS = [
  PERMISSIONS.PURCHASES_MANAGE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;

export type SupplierStatementLineKind = 'PURCHASE' | 'RETURN' | 'PAYMENT';

export type SupplierStatementLineDto = {
  date: string;
  kind: SupplierStatementLineKind;
  /** Document label and number, e.g. "PO 12", "PR 15" (return) or "PAY 3" (payment). */
  reference: string;
  documentId: string | null;
  description: string;
  /** Increases what we owe (the credit part of a purchase). "0.00" otherwise. */
  purchased: string;
  /** Reduces what we owe (a return of a credit purchase, or a payment made). "0.00" otherwise. */
  reduced: string;
  /** Running balance due to the supplier after this line (negative = the supplier holds an advance of ours). */
  balance: string;
};

export type SupplierStatementDto = {
  supplier: { id: string; name: string; tin: string | null; paymentTermDays: number };
  company: { tradeName: string; tin: string; address: string };
  from: string;
  to: string;
  openingBalance: string;
  lines: SupplierStatementLineDto[];
  totalPurchased: string;
  totalReduced: string;
  closingBalance: string;
};

/** What we owe a supplier: Σ open balance of credit purchases minus advances paid (same figure as the AP ageing). */
export type SupplierBalanceDto = { supplierId: string; owed: string; advance: string; balance: string };
