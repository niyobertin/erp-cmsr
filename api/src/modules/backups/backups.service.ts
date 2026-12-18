/**
 * Nightly encrypted backups and the weekly restore test (CMSR-82, CIS 7.26).
 *
 *  - backup: an AES-256-GCM encrypted pg_dump (lib/backup.ts) into BACKUP_DIR, a copy into BACKUP_OFFSITE_DIR (checked by
 *    SHA-256), then files older than BACKUP_RETENTION_DAYS are removed (the newest is always kept). Every run is a
 *    BackupRun row, which is never deleted.
 *  - restore test: decrypts the latest backup, restores it into a scratch database, compares the tables with the live
 *    database, counts the key rows, and drops the scratch database. A backup that cannot be restored is a failed test.
 *  - schedule: the worker calls runScheduled() every hour; the nightly backup runs once per Kigali day after BACKUP_HOUR,
 *    the restore test every RESTORE_TEST_INTERVAL_DAYS days.
 */
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { access, copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { kigaliDayStart, toKigaliIsoDate, kigaliDateParts, type BackupRunDto, type BackupStatusDto } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { createEncryptedBackup, decryptBackup } from '../../lib/backup.js';
import { config } from '../../lib/config.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';

const HOUR = 3_600_000;
const KEY_TABLES = ['Company', 'User', 'SalesInvoice', 'ElectronicJournal', 'AuditLog', 'StockMovement', 'ZReport'];

type Row = Prisma.BackupRunGetPayload<Record<string, never>>;
const toDto = (row: Row): BackupRunDto => ({
  id: row.id,
  kind: row.kind,
  status: row.status,
  trigger: row.trigger,
  startedAt: row.startedAt.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
  fileName: row.fileName,
  sizeBytes: row.sizeBytes === null ? null : Number(row.sizeBytes),
  sha256: row.sha256,
  offsiteStatus: row.offsiteStatus,
  detail: row.detail as BackupRunDto['detail'],
  error: row.error,
});

async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 480);

/** Removes backups older than the retention period from the folder, always keeping the newest one. */
async function prune(dir: string, now = Date.now()): Promise<number> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.cmsrbk') && (name.startsWith('nightly-') || name.startsWith('manual-')));
  } catch {
    return 0;
  }
  const files = await Promise.all(names.map(async (name) => ({ name, mtime: (await stat(path.join(dir, name))).mtimeMs })));
  files.sort((a, b) => b.mtime - a.mtime);
  const cutoff = now - config.BACKUP_RETENTION_DAYS * 24 * HOUR;
  let removed = 0;
  for (const file of files.slice(1)) {
    if (file.mtime < cutoff) {
      await rm(path.join(dir, file.name), { force: true });
      removed += 1;
    }
  }
  return removed;
}

/** Writes one encrypted backup, copies it off-site and prunes old ones. Always leaves a BackupRun row. */
export async function runBackup(trigger: 'SCHEDULE' | 'MANUAL', userId?: string): Promise<BackupRunDto> {
  const run = await prisma.backupRun.create({ data: { kind: 'BACKUP', trigger, triggeredById: userId ?? null } });
  try {
    const file = await createEncryptedBackup({ prefix: trigger === 'SCHEDULE' ? 'nightly' : 'manual' });
    const [digest, info] = await Promise.all([sha256(file), stat(file)]);
    let offsiteStatus = 'SKIPPED';
    let error: string | null = null;
    if (config.BACKUP_OFFSITE_DIR) {
      try {
        await mkdir(config.BACKUP_OFFSITE_DIR, { recursive: true, mode: 0o700 });
        const target = path.join(config.BACKUP_OFFSITE_DIR, path.basename(file));
        await copyFile(file, target);
        if ((await sha256(target)) !== digest) throw new Error('the off-site copy does not match the backup');
        offsiteStatus = 'OK';
        await prune(config.BACKUP_OFFSITE_DIR);
      } catch (offsiteError) {
        offsiteStatus = 'FAILED';
        error = `Off-site copy failed: ${message(offsiteError)}`;
      }
    }
    await prune(path.dirname(file));
    const done = await prisma.backupRun.update({
      where: { id: run.id },
      data: { status: offsiteStatus === 'FAILED' ? 'FAILED' : 'OK', finishedAt: new Date(), fileName: path.basename(file), sizeBytes: info.size, sha256: digest, offsiteStatus, error },
    });
    if (userId) await prisma.$transaction((tx) => auditService.record(tx, { userId, action: 'CREATE', entity: 'BackupRun', entityId: run.id, after: { kind: 'BACKUP', file: path.basename(file), offsiteStatus } }));
    return toDto(done);
  } catch (error) {
    const failed = await prisma.backupRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: new Date(), error: message(error) } });
    logger.error({ err: error }, 'database backup failed');
    return toDto(failed);
  }
}

function scratchUrl(name: string): string {
  const url = new URL(config.DATABASE_URL);
  url.pathname = `/${name}`;
  url.search = '';
  return url.toString();
}

function run(command: string, args: string[], url: URL): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) }, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}: ${stderr.trim().slice(0, 300)}`))));
  });
}

/** Restores the backup into a scratch database and checks it against the live one. Throws when it cannot be restored. */
async function restoreAndCheck(file: string): Promise<{ tables: number; rows: number; liveTables: number }> {
  const name = `cmsr_restore_test_${Date.now()}_${randomBytes(2).toString('hex')}`;
  const tmp = path.join(os.tmpdir(), `${name}.dump`);
  const url = new URL(config.DATABASE_URL);
  let scratch: PrismaClient | null = null;
  let created = false;
  try {
    await decryptBackup(file, tmp);
    await prisma.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    created = true;
    await run('pg_restore', ['--no-owner', '--exit-on-error', '--host', url.hostname, '--port', url.port || '5432', '--username', decodeURIComponent(url.username), '--dbname', name, tmp], url);
    scratch = new PrismaClient({ datasourceUrl: scratchUrl(name) });
    const tableCount = async (client: PrismaClient | typeof prisma) =>
      Number((await client.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)[0]!.n);
    const [tables, liveTables] = [await tableCount(scratch), await tableCount(prisma)];
    if (tables === 0) throw new Error('the restored database has no tables');
    if (tables !== liveTables) throw new Error(`the restored database has ${tables} tables, the live one ${liveTables}`);
    let rows = 0;
    for (const table of KEY_TABLES) {
      const result = await scratch.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM "${table}"`);
      rows += Number(result[0]!.n);
    }
    return { tables, rows, liveTables };
  } finally {
    await scratch?.$disconnect().catch(() => undefined);
    if (created) await prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch((error) => logger.warn({ err: error }, 'could not drop the restore-test database'));
    await rm(tmp, { force: true });
  }
}

/**
 * The newest successful backup whose file is still on disk. On a host with a temporary disk (a free Render service) the
 * files are lost at every restart while the BackupRun rows stay, so the newest row may point at a file that is gone.
 */
async function latestRestorableBackup(): Promise<Row | null> {
  const rows = await prisma.backupRun.findMany({ where: { kind: 'BACKUP', status: 'OK', fileName: { not: null } }, orderBy: { startedAt: 'desc' }, take: 10 });
  for (const row of rows) {
    const exists = await access(path.join(path.resolve(config.BACKUP_DIR), row.fileName!)).then(() => true, () => false);
    if (exists) return row;
  }
  return null;
}

/** Restore test of the newest successful backup that is still on disk. */
export async function runRestoreTest(trigger: 'SCHEDULE' | 'MANUAL', userId?: string): Promise<BackupRunDto> {
  const source = await latestRestorableBackup();
  const test = await prisma.backupRun.create({ data: { kind: 'RESTORE_TEST', trigger, triggeredById: userId ?? null, fileName: source?.fileName ?? null } });
  try {
    if (!source?.fileName) throw new Error('there is no backup file on disk to restore yet (backup files are lost when the server disk is temporary; mount a persistent disk at BACKUP_DIR)');
    const file = path.join(path.resolve(config.BACKUP_DIR), source.fileName);
    const detail = await restoreAndCheck(file);
    const done = await prisma.backupRun.update({ where: { id: test.id }, data: { status: 'OK', finishedAt: new Date(), detail, sha256: source.sha256 } });
    if (userId) await prisma.$transaction((tx) => auditService.record(tx, { userId, action: 'CREATE', entity: 'BackupRun', entityId: test.id, after: { kind: 'RESTORE_TEST', ...detail } }));
    return toDto(done);
  } catch (error) {
    const failed = await prisma.backupRun.update({ where: { id: test.id }, data: { status: 'FAILED', finishedAt: new Date(), error: message(error) } });
    logger.error({ err: error }, 'restore test failed');
    return toDto(failed);
  }
}

/** Called hourly by the worker: the nightly backup once per Kigali day after BACKUP_HOUR, and the restore test when due. */
export async function runScheduled(now = new Date()): Promise<{ backup: boolean; restoreTest: boolean }> {
  // A run that never finished (the process died) must not block the schedule for ever.
  await prisma.backupRun.updateMany({ where: { status: 'RUNNING', startedAt: { lt: new Date(now.getTime() - 2 * HOUR) } }, data: { status: 'FAILED', finishedAt: now, error: 'The run did not finish (the worker stopped)' } });
  const result = { backup: false, restoreTest: false };
  const dayStart = kigaliDayStart(toKigaliIsoDate(now));
  if (kigaliDateParts(now).hour >= config.BACKUP_HOUR) {
    const today = await prisma.backupRun.findFirst({ where: { kind: 'BACKUP', startedAt: { gte: dayStart }, status: { in: ['OK', 'RUNNING'] } } });
    if (!today) {
      await runBackup('SCHEDULE');
      result.backup = true;
    }
  }
  const since = new Date(now.getTime() - config.RESTORE_TEST_INTERVAL_DAYS * 24 * HOUR);
  const hasBackup = await latestRestorableBackup();
  const recentTest = await prisma.backupRun.findFirst({ where: { kind: 'RESTORE_TEST', startedAt: { gte: since }, status: { in: ['OK', 'RUNNING'] } } });
  if (hasBackup && !recentTest) {
    await runRestoreTest('SCHEDULE');
    result.restoreTest = true;
  }
  return result;
}

export async function status(): Promise<BackupStatusDto> {
  const [runs, lastBackup, lastRestoreTest] = await Promise.all([
    prisma.backupRun.findMany({ orderBy: { startedAt: 'desc' }, take: 30 }),
    prisma.backupRun.findFirst({ where: { kind: 'BACKUP' }, orderBy: { startedAt: 'desc' } }),
    prisma.backupRun.findFirst({ where: { kind: 'RESTORE_TEST' }, orderBy: { startedAt: 'desc' } }),
  ]);
  return {
    offsiteConfigured: Boolean(config.BACKUP_OFFSITE_DIR),
    retentionDays: config.BACKUP_RETENTION_DAYS,
    lastBackup: lastBackup ? toDto(lastBackup) : null,
    lastRestoreTest: lastRestoreTest ? toDto(lastRestoreTest) : null,
    runs: runs.map(toDto),
  };
}

