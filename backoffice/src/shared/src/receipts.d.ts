import { z } from 'zod';
/** GET /receipts/counters: X/Z report users (reports.xz), settings managers and the Auditor. */
export declare const RECEIPT_COUNTER_PERMISSIONS: readonly ["reports.xz", "settings.manage", "audit.view"];
export declare const receiptCountersQuerySchema: z.ZodObject<{
    deviceId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    deviceId: string;
}, {
    deviceId: string;
}>;
export type ReceiptCountersDto = {
    deviceId: string;
    deviceSerial: string;
    /** Total counter (B in "A/B RT"). */
    total: number;
    labels: {
        label: string;
        lastNo: number;
        mismatchAt: string | null;
        mismatchNote: string | null;
    }[];
    lastMismatch: {
        label: string;
        at: string;
        note: string;
    } | null;
};
