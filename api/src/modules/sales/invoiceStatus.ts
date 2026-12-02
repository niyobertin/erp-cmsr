import type { InvoiceStatus } from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';

/**
 * Allowed invoice status changes (CMSR-56, RRA #28). The sale flow moves DRAFT / PENDING_SIGNATURE to
 * APPROVED or FAILED; once APPROVED, the only move is to REFUNDED (set by the refund flow, step 36).
 * The database trigger enforces the same rule.
 */
const ALLOWED: Record<InvoiceStatus, readonly InvoiceStatus[]> = {
  DRAFT: ['PENDING_SIGNATURE', 'CANCELLED'],
  PENDING_SIGNATURE: ['APPROVED', 'FAILED'],
  APPROVED: ['REFUNDED'],
  FAILED: [],
  CANCELLED: [],
  REFUNDED: [],
};

export const canChangeInvoiceStatus = (from: InvoiceStatus, to: InvoiceStatus): boolean => ALLOWED[from].includes(to);

export function assertInvoiceStatusChange(from: InvoiceStatus, to: InvoiceStatus): void {
  if (!canChangeInvoiceStatus(from, to)) {
    throw new AppError(409, 'INVOICE_LOCKED', `An invoice cannot go from ${from} to ${to}`);
  }
}
