import { mkdir, readFile, stat, utimes, writeFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { kigaliDayStart, toKigaliIsoDate } from '@cmsr/shared';
import { createApp } from '../../app.js';
import { config } from '../../lib/config.js';
import { prisma } from '../../lib/prisma.js';
import { createTestCompany, createTestUser } from '../../test/helpers.js';
import { runScheduled } from './backups.service.js';

const app = createApp();
const mutable = config as { BACKUP_OFFSITE_DIR: string | undefined };
const offsite = path.join(os.tmpdir(), `cmsr-offsite-${Date.now()}`);
let setup: Awaited<ReturnType<typeof createTestCompany>>;
let auditor: Awaited<ReturnType<typeof createTestUser>>;

beforeAll(async () => {
  await prisma.backupRun.updateMany({ data: { status: 'FAILED' } });
  await mkdir(config.BACKUP_DIR, { recursive: true });
  setup = await createTestCompany('BACKUP TEST LTD');
  auditor = await createTestUser({ roleId: setup.roles.Auditor, companyId: setup.company.id, branchIds: [setup.hq.id] });
});
afterAll(async () => {
  mutable.BACKUP_OFFSITE_DIR = undefined;
  await rm(offsite, { recursive: true, force: true });
  await prisma.$disconnect();
});

const post = (url: string, auth: Record<string, string> = setup.admin.auth) => request(app).post(url).set(auth);
const get = (url: string, auth: Record<string, string> = setup.admin.auth) => request(app).get(url).set(auth);

describe('backups and restore test (CMSR-82)', { timeout: 120_000 }, () => {
  it('writes an encrypted backup, copies it off-site with a matching checksum, and prunes old files', async () => {
    mutable.BACKUP_OFFSITE_DIR = offsite;
    const old = path.join(config.BACKUP_DIR, 'nightly-20200101T000000Z-aaaaaa.cmsrbk');
    await writeFile(old, 'old');
    const longAgo = new Date(Date.now() - 90 * 86_400_000);
    await utimes(old, longAgo, longAgo);

    const run = (await post('/api/v1/backups/run').expect(201)).body;
    expect(run).toMatchObject({ kind: 'BACKUP', status: 'OK', trigger: 'MANUAL', offsiteStatus: 'OK', error: null });
    expect(run.fileName).toMatch(/^manual-.*\.cmsrbk$/);
    const file = path.join(config.BACKUP_DIR, run.fileName);
    expect((await readFile(file)).subarray(0, 7).toString()).toBe('CMSRBK1');
    expect(run.sizeBytes).toBe((await stat(file)).size);
    expect((await readFile(path.join(offsite, run.fileName))).equals(await readFile(file))).toBe(true);
    expect(await readdir(config.BACKUP_DIR)).not.toContain(path.basename(old)); // older than the retention period
    const status = (await get('/api/v1/backups').expect(200)).body;
    expect(status).toMatchObject({ offsiteConfigured: true, lastBackup: { id: run.id } });
    expect(await prisma.auditLog.count({ where: { entity: 'BackupRun', entityId: run.id } })).toBeGreaterThan(0);
  });

  it('the restore test restores the latest backup into a scratch database and drops it; a damaged backup fails', async () => {
    const ok = (await post('/api/v1/backups/restore-test').expect(201)).body;
    expect(ok).toMatchObject({ kind: 'RESTORE_TEST', status: 'OK', error: null });
    expect(ok.detail.tables).toBeGreaterThan(20);
    expect(ok.detail.tables).toBe(ok.detail.liveTables);
    expect(ok.detail.rows).toBeGreaterThan(0);
    const leftover = await prisma.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database WHERE datname LIKE 'cmsr_restore_test_%'`;
    expect(leftover).toEqual([]);

    // Damage the newest backup: it can no longer be decrypted, so the test must fail and say so.
    const latest = await prisma.backupRun.findFirstOrThrow({ where: { kind: 'BACKUP', status: 'OK' }, orderBy: { startedAt: 'desc' } });
    const file = path.join(config.BACKUP_DIR, latest.fileName!);
    const bytes = await readFile(file);
    bytes[bytes.length - 40] = bytes[bytes.length - 40]! ^ 0xff;
    await writeFile(file, bytes);
    const failed = (await post('/api/v1/backups/restore-test').expect(201)).body;
    expect(failed.status).toBe('FAILED');
    expect(failed.error).toBeTruthy();
    expect(await prisma.$queryRaw<{ datname: string }[]>`SELECT datname FROM pg_database WHERE datname LIKE 'cmsr_restore_test_%'`).toEqual([]);
  });

  it('the schedule runs one backup per Kigali day after BACKUP_HOUR and a restore test when due', async () => {
    await prisma.backupRun.updateMany({ data: { status: 'FAILED' } });
    const tenAm = new Date(kigaliDayStart(toKigaliIsoDate()).getTime() + 10 * 3_600_000);
    const first = await runScheduled(tenAm);
    expect(first.backup).toBe(true);
    const second = await runScheduled(tenAm);
    expect(second).toEqual({ backup: false, restoreTest: false });
    const run = await prisma.backupRun.findFirstOrThrow({ where: { kind: 'BACKUP', trigger: 'SCHEDULE' }, orderBy: { startedAt: 'desc' } });
    expect(run.fileName).toMatch(/^nightly-/);
    expect(first.restoreTest).toBe(true);
    expect(await prisma.backupRun.count({ where: { kind: 'RESTORE_TEST', trigger: 'SCHEDULE', status: 'OK' } })).toBe(1);
    // Backup runs are evidence: they cannot be deleted.
    await expect(prisma.backupRun.delete({ where: { id: run.id } })).rejects.toThrow(/cannot be deleted/);
  });

  it('only settings.manage may start runs; the auditor may read the history', async () => {
    await post('/api/v1/backups/run', auditor.auth).expect(403);
    await get('/api/v1/backups', { ...auditor.auth, 'x-branch-id': setup.hq.id }).expect(200);
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await get('/api/v1/backups', cashier.auth).expect(403);
  });
});

describe('auditor views (CMSR-82, CIS 7.26)', () => {
  const asAuditor = () => ({ ...auditor.auth, 'x-branch-id': setup.hq.id });

  it('shows settings, devices, roles and backup status, read-only', async () => {
    const overview = (await get('/api/v1/audit/overview', asAuditor()).expect(200)).body;
    expect(overview.company).toMatchObject({ tin: setup.company.tin, tradeName: 'BACKUP TEST LTD' });
    expect(overview.settings.length).toBeGreaterThan(3);
    expect(overview.taxRates.map((r: { code: string }) => r.code)).toEqual(expect.arrayContaining(['A', 'B']));
    expect(overview.roles.find((r: { name: string }) => r.name === 'Auditor').permissions).toContain('audit.view');
    expect(overview.backups.lastBackupAt).toBeTruthy();
    // The auditor can change nothing: every write is refused before it reaches a handler.
    for (const [method, url] of [['put', '/api/v1/settings/receiptWidth'], ['post', '/api/v1/backups/run'], ['post', '/api/v1/reports/z'], ['post', '/api/v1/stock/counts']] as const) {
      const res = await request(app)[method](url).set(asAuditor()).send({});
      expect(res.status, `${method} ${url}`).toBe(403);
    }
    const cashier = await createTestUser({ roleId: setup.roles.Cashier, companyId: setup.company.id, branchIds: [setup.hq.id] });
    await get('/api/v1/audit/overview', { ...cashier.auth, 'x-branch-id': setup.hq.id }).expect(403);
  });

  it('browses the company\'s data tables, hides secret columns and refuses unknown tables', async () => {
    const tables = (await get('/api/v1/audit/tables', asAuditor()).expect(200)).body.data;
    expect(tables.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(['User', 'Branch', 'SalesInvoice']));
    const users = (await get('/api/v1/audit/tables/User', asAuditor()).expect(200)).body;
    expect(users.total).toBeGreaterThanOrEqual(2);
    expect(users.masked.length).toBeGreaterThan(0);
    for (const column of users.masked) expect(new Set(users.rows.map((row: Record<string, unknown>) => row[column]))).toEqual(new Set(['••••']));
    expect(JSON.stringify(users.rows)).not.toMatch(/\$2[aby]\$|argon2/i);
    // Only the caller's company is visible.
    const other = await createTestCompany('OTHER BACKUP LTD');
    expect((await get('/api/v1/audit/tables/Branch', asAuditor()).expect(200)).body.rows.map((r: { id: string }) => r.id)).not.toContain(other.hq.id);
    await get('/api/v1/audit/tables/NoSuchTable', asAuditor()).expect(404);
    await get('/api/v1/audit/tables/User%22%3B%20DROP%20TABLE%20%22User', asAuditor()).expect(400);
  });
});
