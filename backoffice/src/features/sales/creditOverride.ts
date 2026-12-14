import { ApiClientError, type CreditLimitExceededDetails } from '@cmsr/shared';

/**
 * The details of a 422 CREDIT_LIMIT_EXCEEDED, or null for any other error. Screens use it to open the
 * manager-approval dialog instead of showing a dead-end message (CMSR-40).
 */
export function creditLimitDetails(error: unknown): CreditLimitExceededDetails | null {
  if (!(error instanceof ApiClientError) || error.code !== 'CREDIT_LIMIT_EXCEEDED') return null;
  const details = error.details as Partial<CreditLimitExceededDetails> | undefined;
  if (!details || typeof details.customerId !== 'string') return null;
  return {
    customerId: details.customerId,
    limit: details.limit ?? '0.00',
    outstanding: details.outstanding ?? '0.00',
    creditAmount: details.creditAmount ?? '0.00',
    available: details.available ?? '0.00',
    noCredit: Boolean(details.noCredit),
  };
}
