import path from 'node:path';
import { requireTin } from '../../lib/tin.js';
import type { PrismaClient } from '@prisma/client';
import { ADMIN_ROLE_NAME, tinResetConfirmText, type ServiceModeStatusDto, type TinResetInput, type TinResetResultDto } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { createEncryptedBackup } from '../../lib/backup.js';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { requireCompany } from '../../lib/tenant.js';

export type ServiceContext = { userId: string; companyId: string | null; roleName: string | null; ip?: string };

/**
 * Tables that survive a TIN reset: the audit trail (append-only), login/role setup (the admin user and
 * roles stay), the company/branch/device/printer setup, settings, and national RRA reference data
 * (tax rates, codes, item classes). Every other table in the schema is wiped, so a table added later is
 * wiped by default instead of leaking data of the previous TIN.
 */
export const TIN_RESET_KEEP_TABLES = [
  '_prisma_migrations', 'SchemaMetadata', 'AuditLog',
  'User', 'RefreshToken', 'AuthCode', 'Role', 'Permission', 'RolePermission', 'UserBranch',
  'Company', 'Branch', 'Device', 'Printer', 'AppSetting',
  'TaxRate', 'CodeClass', 'Code', 'ItemClass',
] as const;

export async function getStatus(db: PrismaClient, ctx: Pick<ServiceContext, 'companyId'>): Promise<ServiceModeStatusDto> {
  const company = ctx.companyId ? await db.company.findUnique({ where: { id: ctx.companyId }, select: { tin: true } }) : null;
  return {
    enabled: config.SERVICE_MODE_ENABLED,
    currentTin: company?.tin ?? null,
    confirmText: company?.tin ? tinResetConfirmText(company.tin) : null,
  };
}

/**
 * Service-mode TIN change (CMSR-21, CIS 7.2 / 7.3). The company TIN only changes here: an encrypted backup of
 * the whole database is written first, then every business table is emptied (counters restart from 1), the
 * TIN is replaced and the devices go back to "not initialized" so device initialization (CMSR-29) must run again.
 * The AuditLog is never truncated; it gets a TIN_RESET row that records the backup path.
 */
export async function resetTin(
  db: PrismaClient,
  input: TinResetInput,
  ctx: ServiceContext,
  options: { databaseUrl?: string } = {},
): Promise<TinResetResultDto> {
  if (!config.SERVICE_MODE_ENABLED) {
    throw new AppError(403, 'SERVICE_MODE_DISABLED', 'Service mode is not enabled on this server (SERVICE_MODE_ENABLED).');
  }
  if (ctx.roleName !== ADMIN_ROLE_NAME) throw new AppError(403, 'ADMIN_REQUIRED', 'Only an Admin can reset the TIN.');
  const companyId = requireCompany(ctx);
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });

  const currentTin = requireTin(company.tin);
  if (input.confirmText !== tinResetConfirmText(currentTin)) {
    throw new AppError(400, 'CONFIRMATION_MISMATCH', `Type exactly "${tinResetConfirmText(currentTin)}" to confirm.`, {
      fieldErrors: { confirmText: [`Type exactly "${tinResetConfirmText(currentTin)}"`] },
    });
  }
  if (input.newTin === company.tin) throw new AppError(422, 'TIN_UNCHANGED', 'The new TIN is the same as the current TIN.');
  if (await db.company.findUnique({ where: { tin: input.newTin }, select: { id: true } })) {
    throw new AppError(409, 'TIN_TAKEN', 'Another company already uses this TIN.');
  }
  // A reset empties business tables for the whole database, so it is only allowed on a single-company installation.
  if ((await db.company.count()) > 1) {
    throw new AppError(409, 'MULTIPLE_COMPANIES', 'A TIN reset wipes the whole database and is only allowed when there is exactly one company.');
  }

  // 1. Backup first. If it fails nothing has been changed.
  const backupPath = await createEncryptedBackup({ prefix: `tin-reset-${company.tin}`, databaseUrl: options.databaseUrl });

  // 2. Wipe + replace the TIN in one transaction (TRUNCATE is transactional in PostgreSQL). The immutability
  //    triggers on fiscal tables guard UPDATE/DELETE rows; TRUNCATE is the sanctioned service-mode wipe.
  const wipedTables = await db.$transaction(
    async (tx) => {
      const tables = (await tx.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)
        .map((row) => row.tablename)
        .filter((name) => !(TIN_RESET_KEEP_TABLES as readonly string[]).includes(name));
      if (tables.length > 0) {
        await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((name) => `"${name.replace(/"/g, '""')}"`).join(', ')} RESTART IDENTITY`);
      }
      await tx.company.update({ where: { id: companyId }, data: { tin: input.newTin } });
      await tx.device.updateMany({
        data: {
          initializedAt: null, dvcId: null, sdcId: null, mrcNo: null, lastHealthOkAt: null,
          lastSaleInvcNo: 0, lastPchsInvcNo: 0, lastSaleRcptNo: 0,
        },
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'TIN_RESET',
        entity: 'Company',
        entityId: companyId,
        before: { tin: company.tin },
        after: { tin: input.newTin, backupPath, wipedTables: tables.length },
        reason: 'Service-mode TIN change',
        ip: ctx.ip,
      });
      return tables.length;
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  return { previousTin: currentTin, newTin: input.newTin, backupFile: path.basename(backupPath), wipedTables };
}
