import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';
/** Electronic journal (CMSR-81): viewing, verifying and exporting are audit tasks. */
export const JOURNAL_PERMISSIONS = [PERMISSIONS.AUDIT_VIEW];
export const JOURNAL_LABELS = ['NS', 'NR', 'CS', 'CR', 'TS', 'TR', 'PS', 'X', 'Z'];
const blank = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const isoDate = z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-01').optional());
export const listJournalQuerySchema = z.object({
    deviceId: z.preprocess(blank, z.string().uuid().optional()),
    /** Kigali calendar days, inclusive. */
    from: isoDate,
    to: isoDate,
    label: z.preprocess(blank, z.enum(JOURNAL_LABELS).optional()),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export const verifyJournalQuerySchema = z.object({ deviceId: z.string({ required_error: 'Choose a device' }).uuid() });
export const exportJournalQuerySchema = z.object({ deviceId: z.preprocess(blank, z.string().uuid().optional()), from: isoDate, to: isoDate });
//# sourceMappingURL=journal.js.map