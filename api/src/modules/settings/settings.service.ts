import { Prisma } from '@prisma/client';
import {
  SETTING_DEFINITIONS,
  SETTING_KEYS,
  parseSettingValue,
  type SettingKey,
  type SettingsDto,
  type TaxRateDto,
  type VersionDto,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { config } from '../../lib/config.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany, type TenantContext } from '../../lib/tenant.js';

/** Settings are per company (AppSetting is keyed by companyId + key). Tax rates are national and global. */
export type ServiceContext = TenantContext;

/** Every known setting of the caller's company: the stored value, or the default when none is stored. */
export async function getSettings(ctx: Pick<ServiceContext, 'companyId'>): Promise<SettingsDto> {
  const rows = await prisma.appSetting.findMany({ where: { companyId: companyFilter(ctx), key: { in: SETTING_KEYS } } });
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const entries = SETTING_KEYS.map((key) => [key, stored.has(key) ? stored.get(key) : SETTING_DEFINITIONS[key].defaultValue]);
  return Object.fromEntries(entries) as SettingsDto;
}

/** Validates the value for its key, stores it and records SETTING_CHANGE with the reason. */
export async function updateSetting<K extends SettingKey>(
  key: K,
  rawValue: unknown,
  reason: string,
  ctx: ServiceContext,
): Promise<{ key: K; value: SettingsDto[K] }> {
  const companyId = requireCompany(ctx);
  const value = parseSettingValue(key, rawValue);
  const json = (value === null ? Prisma.JsonNull : value) as Prisma.InputJsonValue | typeof Prisma.JsonNull;
  await prisma.$transaction(async (tx) => {
    const where = { companyId_key: { companyId, key } };
    const existing = await tx.appSetting.findUnique({ where });
    await tx.appSetting.upsert({ where, create: { companyId, key, value: json }, update: { value: json } });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'SETTING_CHANGE',
      entity: 'AppSetting',
      entityId: key,
      before: { value: existing ? existing.value : SETTING_DEFINITIONS[key].defaultValue },
      after: { value },
      reason,
      ip: ctx.ip,
    });
  });
  return { key, value };
}

export async function listTaxRates(): Promise<TaxRateDto[]> {
  const rows = await prisma.taxRate.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  return rows.map((row) => ({
    code: row.code,
    name: row.name,
    rate: row.rate.toFixed(2),
    sortOrder: row.sortOrder,
    active: row.active,
    source: row.source === 'RRA' ? 'RRA' : 'SEED',
  }));
}

export async function getVersion(ctx: Pick<ServiceContext, 'companyId'>): Promise<VersionDto> {
  const { softwareVersion } = await getSettings(ctx);
  return {
    cisName: config.CIS_NAME,
    cisVersion: config.CIS_VERSION,
    softwareVersion,
    buildHash: process.env.BUILD_HASH ?? 'dev',
  };
}
