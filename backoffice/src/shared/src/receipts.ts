import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** GET /receipts/counters: X/Z report users (reports.xz), settings managers and the Auditor. */
export const RECEIPT_COUNTER_PERMISSIONS = [PERMISSIONS.REPORTS_XZ, PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW] as const;

export const receiptCountersQuerySchema = z.object({ deviceId: z.string({ required_error: 'deviceId is required' }).uuid() });

export type ReceiptCountersDto = {
  deviceId: string;
  deviceSerial: string;
  /** Total counter (B in "A/B RT"). */
  total: number;
  labels: { label: string; lastNo: number; mismatchAt: string | null; mismatchNote: string | null }[];
  lastMismatch: { label: string; at: string; note: string } | null;
};
