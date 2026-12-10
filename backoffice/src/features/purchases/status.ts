import type { IncomingPurchaseStatus } from '@cmsr/shared';

/** Badge colour per RRA purchase status (always shown with its text label). */
export const STATUS_TONE: Record<IncomingPurchaseStatus, 'amber' | 'green' | 'slate'> = { NEW: 'amber', ACCEPTED: 'green', REJECTED: 'slate' };
