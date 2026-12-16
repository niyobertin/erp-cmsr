import { AUDITOR_PERMISSIONS, BACKUP_READ_PERMISSIONS, BACKUP_WRITE_PERMISSIONS, auditTableQuerySchema } from '@cmsr/shared';
import { z } from 'zod';
import { documentRoute, registry } from '../../lib/openapi/registry.js';

const run = registry.register(
  'BackupRun',
  z.object({
    id: z.string().uuid(),
    kind: z.enum(['BACKUP', 'RESTORE_TEST']),
    status: z.enum(['RUNNING', 'OK', 'FAILED']),
    trigger: z.string().openapi({ description: 'SCHEDULE or MANUAL' }),
    startedAt: z.string().datetime(),
    finishedAt: z.string().datetime().nullable(),
    fileName: z.string().nullable(),
    sizeBytes: z.number().nullable(),
    sha256: z.string().nullable(),
    offsiteStatus: z.string().nullable().openapi({ description: 'OK, SKIPPED (no off-site folder) or FAILED' }),
    detail: z.object({ tables: z.number(), rows: z.number(), liveTables: z.number() }).nullable().openapi({ description: 'Restore test: what the restored copy held' }),
    error: z.string().nullable(),
  }),
);

documentRoute({
  method: 'get',
  path: '/api/v1/backups',
  tag: 'Backups',
  summary: 'Backup and restore-test history',
  access: BACKUP_READ_PERMISSIONS,
  responses: { 200: { description: 'Status', schema: z.object({ offsiteConfigured: z.boolean(), retentionDays: z.number(), lastBackup: run.nullable(), lastRestoreTest: run.nullable(), runs: z.array(run) }) } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/backups/run',
  tag: 'Backups',
  summary: 'Run an encrypted backup now',
  description: 'AES-256-GCM encrypted pg_dump into BACKUP_DIR, copied to BACKUP_OFFSITE_DIR when configured (SHA-256 checked). The worker does the same every night.',
  access: BACKUP_WRITE_PERMISSIONS,
  responses: { 201: { description: 'The run (status OK or FAILED)', schema: run } },
});
documentRoute({
  method: 'post',
  path: '/api/v1/backups/restore-test',
  tag: 'Backups',
  summary: 'Restore the latest backup into a scratch database and check it',
  description: 'Compares the tables with the live database and counts the key rows; the scratch database is dropped. The worker does this every week.',
  access: BACKUP_WRITE_PERMISSIONS,
  responses: { 201: { description: 'The run (status OK or FAILED)', schema: run } },
});

documentRoute({
  method: 'get',
  path: '/api/v1/audit/overview',
  tag: 'Audit',
  summary: 'Read-only configuration overview for the auditor',
  description: 'Company, settings, tax rates, branches, devices, roles with their permissions, journal size and the last backup / restore test.',
  access: AUDITOR_PERMISSIONS,
  responses: { 200: { description: 'Overview', schema: z.object({}).passthrough() } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/audit/tables',
  tag: 'Audit',
  summary: 'Data tables of the company with row counts',
  description: 'Only tables that carry a companyId are listed.',
  access: AUDITOR_PERMISSIONS,
  responses: { 200: { description: 'Tables', schema: z.object({ data: z.array(z.object({ name: z.string(), rows: z.number() })) }) } },
});
documentRoute({
  method: 'get',
  path: '/api/v1/audit/tables/:name',
  tag: 'Audit',
  summary: 'Rows of one data table (newest first)',
  description: 'Filtered to the caller\'s company. Secret columns (passwords, PIN hashes, tokens, keys) are returned as "••••".',
  access: AUDITOR_PERMISSIONS,
  params: z.object({ name: z.string() }),
  query: auditTableQuerySchema,
  responses: { 200: { description: 'Rows', schema: z.object({}).passthrough() }, 404: { description: 'TABLE_NOT_FOUND' } },
});
