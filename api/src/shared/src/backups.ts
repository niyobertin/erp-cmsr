import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/** Nightly encrypted backups and the weekly restore test (CMSR-82, CIS 7.26). */
export const BACKUP_READ_PERMISSIONS = [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW] as const;
export const BACKUP_WRITE_PERMISSIONS = [PERMISSIONS.SETTINGS_MANAGE] as const;

export type BackupRunDto = {
  id: string;
  kind: 'BACKUP' | 'RESTORE_TEST';
  status: 'RUNNING' | 'OK' | 'FAILED';
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  fileName: string | null;
  sizeBytes: number | null;
  sha256: string | null;
  offsiteStatus: string | null;
  detail: { tables: number; rows: number; liveTables: number } | null;
  error: string | null;
};
export type BackupStatusDto = {
  offsiteConfigured: boolean;
  retentionDays: number;
  lastBackup: BackupRunDto | null;
  lastRestoreTest: BackupRunDto | null;
  runs: BackupRunDto[];
};

/** Auditor screens (CMSR-82): read-only views of settings and data (CIS 7.26). */
export const AUDITOR_PERMISSIONS = [PERMISSIONS.AUDIT_VIEW, PERMISSIONS.SETTINGS_MANAGE] as const;

export type AuditOverviewDto = {
  generatedAt: string;
  company: { tin: string; legalName: string; tradeName: string; vatRegistered: boolean; currency: string };
  version: { cis: string; software: string };
  settings: { key: string; value: unknown }[];
  taxRates: { code: string; name: string; rate: string }[];
  branches: { id: string; bhfId: string; name: string; isHq: boolean; active: boolean }[];
  devices: { id: string; branchName: string; deviceSerial: string; sdcId: string | null; mrcNo: string | null; environment: string; initialized: boolean; active: boolean }[];
  roles: { name: string; permissions: string[]; users: number }[];
  journal: { devices: number; entries: number };
  backups: { lastBackupAt: string | null; lastBackupOk: boolean | null; lastRestoreTestAt: string | null; lastRestoreTestOk: boolean | null };
};

export type AuditTableDto = { name: string; rows: number };
export const auditTableQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type AuditTableQuery = z.output<typeof auditTableQuerySchema>;
export type AuditTableRowsDto = {
  name: string;
  columns: string[];
  rows: Record<string, string | number | boolean | null>[];
  page: number;
  pageSize: number;
  total: number;
  /** Columns whose values are hidden (passwords, tokens, keys, PIN hashes). */
  masked: string[];
};
