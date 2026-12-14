# Nightly backups, restore test and auditor views (CMSR-82, CIS 7.26)

## Backups
- The worker (`backups` loop, hourly) writes one **encrypted pg_dump** per Kigali day once the hour is past `BACKUP_HOUR`
  (default 2), using `lib/backup.ts` (AES-256-GCM, key derived from `APP_ENCRYPTION_KEY`). The file goes to `BACKUP_DIR`
  and a copy to `BACKUP_OFFSITE_DIR` (a mounted off-site or network folder) with a SHA-256 check. Files older than
  `BACKUP_RETENTION_DAYS` (30) are removed from both folders; the newest is always kept.
- **Restore test**: every `RESTORE_TEST_INTERVAL_DAYS` (7) days the latest backup is decrypted and restored into a scratch
  database (`cmsr_restore_test_*`), its tables are compared with the live database, the key rows are counted, and the
  scratch database is dropped. A backup that cannot be restored is a failed test, shown in red.
- Every run is a `BackupRun` row (never deleted, trigger-protected): the evidence for the auditor.
- `GET /api/v1/backups` (settings.manage, audit.view), `POST /backups/run` and `/backups/restore-test` (settings.manage).
- Without `BACKUP_OFFSITE_DIR` the page warns that backups stay on the server only.

## Auditor views (read-only)
- `GET /api/v1/audit/overview`: company, settings, tax rates, branches, devices, roles with permissions, journal size and
  backup status. `GET /audit/tables` and `/audit/tables/:name`: the company's data tables (only tables with a `companyId`,
  filtered to the caller's company, newest first). Columns that hold secrets (passwords, PIN hashes, tokens, keys) are shown
  as `••••`; stored API responses (`IdempotencyKey`) are not listed.
- The Auditor role cannot change anything: `readOnlyForAuditor` rejects every non-GET request, and the new routes are GET
  only. The electronic journal screen and its verification already exist (CMSR-81).
- Back-office: Settings › Backups, Audit overview, Data tables.
