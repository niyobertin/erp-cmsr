import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/**
 * Cash shifts and cash movements (CMSR-68, CMSR-69).
 *
 * A shift belongs to one branch and one initialized device. While REQUIRE_OPEN_SHIFT is true a receipt
 * cannot be issued without an open shift. Cash sales and cash refunds are read from the invoices linked
 * to the shift (SalesInvoice.shiftId); manual deposits and withdrawals are CashMovement rows.
 */

/** Reading a shift: the till staff, accounting and the Auditor. */
export const CASH_READ_PERMISSIONS = [
  PERMISSIONS.CASH_SHIFT,
  PERMISSIONS.CASH_MOVEMENT,
  PERMISSIONS.ACCOUNTING_MANAGE,
  PERMISSIONS.AUDIT_VIEW,
] as const;

const amount = z.coerce
  .number({ invalid_type_error: 'Enter an amount' })
  .nonnegative('Amount cannot be negative')
  .max(99_999_999_999.99);

const positiveAmount = z.coerce
  .number({ invalid_type_error: 'Enter an amount' })
  .positive('Amount must be more than 0')
  .max(99_999_999_999.99);

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** POST /cash/shifts */
export const openCashShiftSchema = z
  .object({
    openingFloat: amount.default(0),
    note: z.preprocess(blank, z.string().trim().max(400).optional()),
  })
  .strict();
export type OpenCashShiftInput = z.input<typeof openCashShiftSchema>;
export type OpenCashShift = z.output<typeof openCashShiftSchema>;

/** POST /cash/shifts/:id/close — countedCash is what the cashier physically counted. */
export const closeCashShiftSchema = z
  .object({
    countedCash: amount,
    note: z.preprocess(blank, z.string().trim().max(400).optional()),
  })
  .strict();
export type CloseCashShiftInput = z.input<typeof closeCashShiftSchema>;
export type CloseCashShift = z.output<typeof closeCashShiftSchema>;

export const CASH_MOVEMENT_TYPES = ['IN', 'OUT'] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

/** POST /cash/movements — a deposit (IN) or withdrawal (OUT) during the open shift. */
export const createCashMovementSchema = z
  .object({
    type: z.enum(CASH_MOVEMENT_TYPES),
    amount: positiveAmount,
    reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(200),
    reference: z.preprocess(blank, z.string().trim().max(50).optional()),
  })
  .strict();
export type CreateCashMovementInput = z.input<typeof createCashMovementSchema>;
export type CreateCashMovement = z.output<typeof createCashMovementSchema>;

export const CASH_SHIFT_STATUSES = ['OPEN', 'CLOSED'] as const;
export type CashShiftStatus = (typeof CASH_SHIFT_STATUSES)[number];

export const listCashShiftsQuerySchema = z.object({
  status: z.preprocess(blank, z.enum(CASH_SHIFT_STATUSES).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListCashShiftsQuery = z.output<typeof listCashShiftsQuerySchema>;

export const listCashMovementsQuerySchema = z.object({
  shiftId: z.preprocess(blank, z.string().uuid().optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type ListCashMovementsQuery = z.output<typeof listCashMovementsQuerySchema>;

export type CashPaymentTotalDto = {
  methodCd: string;
  methodName: string;
  /** Cash taken in on normal sales. */
  sales: string;
  /** Cash paid out on normal refunds. */
  refunds: string;
  net: string;
};

export type CashShiftTotalsDto = {
  openingFloat: string;
  cashSales: string;
  cashRefunds: string;
  cashIn: string;
  cashOut: string;
  /** openingFloat + cashSales − cashRefunds + cashIn − cashOut. */
  expectedCash: string;
  countedCash: string | null;
  /** countedCash − expectedCash (positive = surplus). Null until closed. */
  variance: string | null;
  saleCount: number;
  refundCount: number;
  /** Every tender, not only cash. */
  saleTotal: string;
  refundTotal: string;
  payments: CashPaymentTotalDto[];
};

export type CashShiftDto = {
  id: string;
  companyId: string;
  branchId: string;
  deviceId: string;
  status: CashShiftStatus;
  openedById: string;
  openedByName: string | null;
  closedById: string | null;
  closedByName: string | null;
  openedAt: string;
  closedAt: string | null;
  closingNote: string | null;
  totals: CashShiftTotalsDto;
};

export type CashShiftListDto = {
  data: CashShiftDto[];
  page: number;
  pageSize: number;
  total: number;
};

export type CashMovementDto = {
  id: string;
  shiftId: string;
  type: CashMovementType;
  amount: string;
  reason: string;
  reference: string | null;
  occurredAt: string;
  createdById: string;
  createdByName: string | null;
};

export type CashMovementListDto = {
  data: CashMovementDto[];
  page: number;
  pageSize: number;
  total: number;
};
