import { Decimal, type OpenDocumentDto } from '@cmsr/shared';

/**
 * Oldest-first allocation of a payment (CMSR-70): walks the open documents in the order given (oldest due date
 * first) and gives each up to its open balance until the amount is used. Returns document id -> allocated amount.
 */
export function autoAllocate(amount: string, documents: Pick<OpenDocumentDto, 'documentId' | 'openBalance'>[]): Record<string, string> {
  let left = new Decimal(amount || 0);
  const result: Record<string, string> = {};
  for (const doc of documents) {
    if (left.lessThanOrEqualTo(0)) break;
    const part = Decimal.min(left, doc.openBalance);
    if (part.greaterThan(0)) {
      result[doc.documentId] = part.toFixed(2);
      left = left.minus(part);
    }
  }
  return result;
}

export type AllocationSummary = {
  allocated: string;
  /** Not allocated to a document: kept as customer credit / supplier advance. */
  unallocated: string;
  /** Messages by document id for an allocation above the open balance. */
  overBalance: Record<string, true>;
  /** True when the allocations are more than the payment. */
  overPayment: boolean;
};

export function summarize(amount: string, allocations: Record<string, string>, documents: Pick<OpenDocumentDto, 'documentId' | 'openBalance'>[]): AllocationSummary {
  const total = new Decimal(amount || 0);
  let allocated = new Decimal(0);
  const overBalance: Record<string, true> = {};
  for (const doc of documents) {
    const value = new Decimal(allocations[doc.documentId] || 0);
    if (value.greaterThan(doc.openBalance)) overBalance[doc.documentId] = true;
    allocated = allocated.plus(value);
  }
  return {
    allocated: allocated.toFixed(2),
    unallocated: Decimal.max(total.minus(allocated), 0).toFixed(2),
    overBalance,
    overPayment: allocated.greaterThan(total),
  };
}
