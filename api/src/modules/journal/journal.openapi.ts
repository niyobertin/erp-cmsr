import { JOURNAL_PERMISSIONS, exportJournalQuerySchema, listJournalQuerySchema, verifyJournalQuerySchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const tag = 'Electronic journal';
const entry = z.object({
  id: z.string(),
  deviceId: z.string().uuid(),
  deviceSerial: z.string(),
  invoiceId: z.string().uuid().nullable(),
  label: z.string().openapi({ example: 'NS' }),
  preview: z.string(),
  prevHash: z.string(),
  hash: z.string().openapi({ description: 'sha256(prevHash + text)' }),
  createdAt: z.string().datetime(),
});
const entrySchema = registry.register('JournalEntry', entry);

documentRoute({
  method: 'get',
  path: '/api/v1/audit/journal',
  tag,
  summary: 'List journal entries',
  description: 'Newest first. `from` / `to` are Kigali calendar days (inclusive).',
  access: JOURNAL_PERMISSIONS,
  query: listJournalQuerySchema,
  responses: { 200: { description: 'One page', schema: z.object({ data: z.array(entrySchema), page: z.number(), pageSize: z.number(), total: z.number() }) } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/audit/journal/:id',
  tag,
  summary: 'One journal entry with its exact printed text',
  access: JOURNAL_PERMISSIONS,
  params: z.object({ id: z.string() }),
  responses: { 200: { description: 'The entry', schema: registry.register('JournalEntryDetail', entry.extend({ text: z.string() })) }, 404: { description: 'JOURNAL_ENTRY_NOT_FOUND' } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/audit/journal/verify',
  tag,
  summary: 'Verify the hash chain of a device',
  description: 'Walks every entry of the device; reports the first entry whose prevHash or hash does not match.',
  access: JOURNAL_PERMISSIONS,
  query: verifyJournalQuerySchema,
  responses: {
    200: {
      description: 'Result',
      schema: registry.register('JournalVerify', z.object({ deviceId: z.string(), ok: z.boolean(), checked: z.number(), firstBrokenId: z.string().nullable(), lastHash: z.string().nullable() })),
    },
    404: { description: 'DEVICE_NOT_FOUND' },
  },
});

documentRoute({
  method: 'get',
  path: '/api/v1/audit/journal/export',
  tag,
  summary: 'Export the journal as a zip',
  description: 'One .txt file per entry (exact printed text) plus manifest.csv with the hashes. Audited (EXPORT).',
  access: JOURNAL_PERMISSIONS,
  query: exportJournalQuerySchema,
  responses: { 200: { description: 'application/zip' } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/audit/journal/devices',
  tag,
  summary: 'Devices with a journal',
  description: 'Initialized devices of the company, for the journal filter and chain verification.',
  access: JOURNAL_PERMISSIONS,
  responses: {
    200: {
      description: 'Devices',
      schema: z.object({ data: z.array(z.object({ id: z.string().uuid(), deviceSerial: z.string(), branchName: z.string(), bhfId: z.string() })) }),
    },
  },
});
