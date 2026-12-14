import { CREDIT_METHOD_CD, Decimal } from '@cmsr/shared';

export type WholesalePayment = { methodCd: string; amount: string };

/**
 * The payment lines of a wholesale invoice (CMSR-55). Without credit the whole total is paid with `methodCd`.
 * On credit, `payNow` is paid with `methodCd` and the remainder goes on credit (method 02) and becomes an open
 * receivable. The server re-checks everything; this only builds what the user chose.
 */
export function buildWholesalePayments(input: {
  total: string;
  credit: boolean;
  methodCd: string;
  payNow: string;
}): WholesalePayment[] {
  const total = new Decimal(input.total || 0);
  if (total.lessThanOrEqualTo(0)) return [];
  if (!input.credit) return [{ methodCd: input.methodCd, amount: total.toFixed(2) }];
  const now = Decimal.min(Decimal.max(new Decimal(input.payNow || 0), 0), total);
  const rest = total.minus(now);
  return [
    ...(now.greaterThan(0) ? [{ methodCd: input.methodCd, amount: now.toFixed(2) }] : []),
    ...(rest.greaterThan(0) ? [{ methodCd: CREDIT_METHOD_CD, amount: rest.toFixed(2) }] : []),
  ];
}

/** Due date shown before invoicing: sale day + the customer's payment terms (yyyy-MM-dd). */
export function dueDateFor(isoDay: string, paymentTermDays: number): string {
  const day = new Date(`${isoDay}T00:00:00Z`);
  return new Date(day.getTime() + paymentTermDays * 86_400_000).toISOString().slice(0, 10);
}
