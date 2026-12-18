/**
 * Read-only auditor views (CMSR-82, CIS 7.26): a settings / configuration overview and a browser of the company's data tables.
 * Nothing here writes. The table browser only shows tables that carry a companyId (filtered to the caller's company) and hides
 * the values of secret columns (passwords, PIN hashes, tokens, keys), so an auditor can inspect data but never see credentials.
 */
import { Prisma } from '@prisma/client';
import { type AuditOverviewDto, type AuditTableDto, type AuditTableQuery, type AuditTableRowsDto } from '@cmsr/shared';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { getSettings } from '../settings/settings.service.js';
import { status as backupStatus } from '../backups/backups.service.js';

const SECRET_COLUMN = /pass(word)?|pin|token|secret|apikey|api_key|privatekey|keyhash|hash(?!$)|otp|signature|sdcKey/i;
/** Columns that are hashes by design and safe to show (the journal chain proves integrity). */
const SAFE_COLUMNS = new Set(['prevHash', 'hash', 'mustChangePassword']);

/** Tables never shown: stored API responses can hold anything the API returned. */
const EXCLUDED_TABLES = new Set(['IdempotencyKey']);

async function companyTables(): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT t.table_name FROM information_schema.tables t
    JOIN information_schema.columns c ON c.table_schema = t.table_schema AND c.table_name = t.table_name AND c.column_name = 'companyId'
    WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
    ORDER BY t.table_name`;
  return rows.map((row) => row.table_name).filter((name) => !EXCLUDED_TABLES.has(name));
}

export async function listTables(companyId: string): Promise<AuditTableDto[]> {
  const names = await companyTables();
  const result: AuditTableDto[] = [];
  for (const name of names) {
    const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM "${name}" WHERE "companyId" = $1::uuid`, companyId);
    result.push({ name, rows: Number(rows[0]!.n) });
  }
  return result;
}

const plain = (value: unknown): string | number | boolean | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Prisma.Decimal) return value.toString();
  return JSON.stringify(value);
};

export async function tableRows(name: string, query: AuditTableQuery, companyId: string): Promise<AuditTableRowsDto> {
  if (!(await companyTables()).includes(name)) throw new AppError(404, 'TABLE_NOT_FOUND', 'This table is not available');
  const columns = (
    await prisma.$queryRaw<{ column_name: string }[]>`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ${name} ORDER BY ordinal_position`
  ).map((row) => row.column_name);
  const masked = columns.filter((column) => SECRET_COLUMN.test(column) && !SAFE_COLUMNS.has(column));
  const total = Number((await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM "${name}" WHERE "companyId" = $1::uuid`, companyId))[0]!.n);
  const shown = columns.filter((column) => !masked.includes(column));
  const select = shown.map((column) => `"${column}"`).join(', ');
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT ${select} FROM "${name}" WHERE "companyId" = $1::uuid ORDER BY 1 DESC LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`,
    companyId,
  );
  return {
    name,
    columns,
    rows: rows.map((row) => Object.fromEntries(columns.map((column) => [column, masked.includes(column) ? '••••' : plain(row[column])]))),
    page: query.page,
    pageSize: query.pageSize,
    total,
    masked,
  };
}

export async function overview(companyId: string): Promise<AuditOverviewDto> {
  const [company, settings, taxRates, branches, devices, roles, journalDevices, journalEntries, backups] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: companyId } }),
    getSettings({ companyId }),
    prisma.taxRate.findMany({ orderBy: { sortOrder: 'asc' } }),
    prisma.branch.findMany({ where: { companyId }, orderBy: { bhfId: 'asc' } }),
    prisma.device.findMany({ where: { branch: { companyId } }, include: { branch: { select: { name: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.role.findMany({ where: { companyId }, include: { _count: { select: { users: true } }, permissions: { select: { permission: { select: { code: true } } } } }, orderBy: { name: 'asc' } }),
    prisma.electronicJournal.groupBy({ by: ['deviceId'], where: { device: { branch: { companyId } } } }),
    prisma.electronicJournal.count({ where: { device: { branch: { companyId } } } }),
    backupStatus(),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    company: { tin: company.tin ?? '', legalName: company.legalName, tradeName: company.tradeName, vatRegistered: company.vatRegistered, currency: company.currency },
    version: { cis: config.CIS_NAME, software: config.CIS_VERSION },
    settings: Object.entries(settings).map(([key, value]) => ({ key, value })),
    taxRates: taxRates.map((rate) => ({ code: rate.code, name: rate.name, rate: rate.rate.toString() })),
    branches: branches.map((branch) => ({ id: branch.id, bhfId: branch.bhfId, name: branch.name, isHq: branch.isHq, active: branch.active })),
    devices: devices.map((device) => ({ id: device.id, branchName: device.branch.name, deviceSerial: device.deviceSerial, sdcId: device.sdcId, mrcNo: device.mrcNo, environment: device.environment, initialized: device.initializedAt !== null, active: device.active })),
    roles: roles.map((role) => ({ name: role.name, permissions: role.permissions.map((p) => p.permission.code).sort(), users: role._count.users })),
    journal: { devices: journalDevices.length, entries: journalEntries },
    backups: {
      lastBackupAt: backups.lastBackup?.startedAt ?? null,
      lastBackupOk: backups.lastBackup ? backups.lastBackup.status === 'OK' : null,
      lastRestoreTestAt: backups.lastRestoreTest?.startedAt ?? null,
      lastRestoreTestOk: backups.lastRestoreTest ? backups.lastRestoreTest.status === 'OK' : null,
    },
  };
}
