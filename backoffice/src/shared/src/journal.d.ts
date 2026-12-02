import { z } from 'zod';
/** Electronic journal (CMSR-81): viewing, verifying and exporting are audit tasks. */
export declare const JOURNAL_PERMISSIONS: readonly ["audit.view"];
export declare const JOURNAL_LABELS: readonly ["NS", "NR", "CS", "CR", "TS", "TR", "PS", "X", "Z"];
export type JournalLabel = (typeof JOURNAL_LABELS)[number];
export declare const listJournalQuerySchema: z.ZodObject<{
    deviceId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    /** Kigali calendar days, inclusive. */
    from: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    to: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    label: z.ZodEffects<z.ZodOptional<z.ZodEnum<["NS", "NR", "CS", "CR", "TS", "TR", "PS", "X", "Z"]>>, "NS" | "NR" | "CS" | "CR" | "TS" | "TR" | "PS" | "X" | "Z" | undefined, unknown>;
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    from?: string | undefined;
    to?: string | undefined;
    label?: "NS" | "NR" | "CS" | "CR" | "TS" | "TR" | "PS" | "X" | "Z" | undefined;
    deviceId?: string | undefined;
}, {
    page?: number | undefined;
    from?: unknown;
    to?: unknown;
    pageSize?: number | undefined;
    label?: unknown;
    deviceId?: unknown;
}>;
export type ListJournalQuery = z.output<typeof listJournalQuerySchema>;
export declare const verifyJournalQuerySchema: z.ZodObject<{
    deviceId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    deviceId: string;
}, {
    deviceId: string;
}>;
export declare const exportJournalQuerySchema: z.ZodObject<{
    deviceId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    from: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    to: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strip", z.ZodTypeAny, {
    from?: string | undefined;
    to?: string | undefined;
    deviceId?: string | undefined;
}, {
    from?: unknown;
    to?: unknown;
    deviceId?: unknown;
}>;
export type JournalEntryDto = {
    id: string;
    deviceId: string;
    deviceSerial: string;
    invoiceId: string | null;
    label: JournalLabel;
    /** First non-empty receipt lines, for the table. */
    preview: string;
    prevHash: string;
    hash: string;
    createdAt: string;
};
export type JournalEntryDetailDto = JournalEntryDto & {
    text: string;
};
export type JournalListDto = {
    data: JournalEntryDto[];
    page: number;
    pageSize: number;
    total: number;
};
export type JournalVerifyDto = {
    deviceId: string;
    ok: boolean;
    checked: number;
    firstBrokenId: string | null;
    lastHash: string | null;
};
export type JournalDeviceDto = {
    id: string;
    deviceSerial: string;
    branchName: string;
    bhfId: string;
};
