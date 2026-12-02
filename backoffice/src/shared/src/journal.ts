import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Electronic journal (CMSR-81): viewing, verifying and exporting are audit tasks. */
export const JOURNAL_PERMISSIONS = [PERMISSIONS.AUDIT_VIEW] as const;

export const JOURNAL_LABELS = ['NS', 'NR', 'CS', 'CR', 'TS', 'TR', 'PS', 'X', 'Z'] as const;
export type JournalLabel = (typeof JOURNAL_LABELS)[number];

const blank = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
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
export type ListJournalQuery = z.output<typeof listJournalQuerySchema>;

export const verifyJournalQuerySchema = z.object({ deviceId: z.string({ required_error: 'Choose a device' }).uuid() });
export const exportJournalQuerySchema = z.object({ deviceId: z.preprocess(blank, z.string().uuid().optional()), from: isoDate, to: isoDate });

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
export type JournalEntryDetailDto = JournalEntryDto & { text: string };
export type JournalListDto = { data: JournalEntryDto[]; page: number; pageSize: number; total: number };
export type JournalVerifyDto = { deviceId: string; ok: boolean; checked: number; firstBrokenId: string | null; lastHash: string | null };
export type JournalDeviceDto = { id: string; deviceSerial: string; branchName: string; bhfId: string };
