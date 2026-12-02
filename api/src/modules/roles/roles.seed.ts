import type { Prisma, PrismaClient } from '@prisma/client';
import { ADMIN_ROLE_NAME, PERMISSION_CODES, PERMISSION_DESCRIPTIONS, SYSTEM_ROLES, SYSTEM_ROLE_NAMES, type SystemRoleName } from '@cmsr/shared';

type Db = Prisma.TransactionClient | PrismaClient;

/**
 * Idempotent: safe to run on every deploy.
 * - Upserts the permission codes.
 * - Creates any missing default-role template (companyId null) with the default matrix.
 * - Gives every existing company its own copy of every default role (ensureCompanyRoles).
 * - Existing roles keep their (possibly edited) permissions, except Admin roles, which always get every code.
 */
export async function seedRolesAndPermissions(db: PrismaClient): Promise<{ createdRoles: string[] }> {
  for (const code of PERMISSION_CODES) {
    await db.permission.upsert({
      where: { code },
      create: { code, description: PERMISSION_DESCRIPTIONS[code] },
      update: { description: PERMISSION_DESCRIPTIONS[code] },
    });
  }

  const createdRoles: string[] = [];
  for (const name of SYSTEM_ROLE_NAMES) {
    const definition = SYSTEM_ROLES[name];
    const existing = await db.role.findFirst({ where: { name, companyId: null } });
    if (!existing) {
      await db.role.create({
        data: {
          name,
          description: definition.description,
          isSystem: true,
          permissions: { createMany: { data: definition.permissions.map((permissionCode) => ({ permissionCode })) } },
        },
      });
      createdRoles.push(name);
      continue;
    }
    if (!existing.isSystem) await db.role.update({ where: { id: existing.id }, data: { isSystem: true } });
  }

  const companies = await db.company.findMany({ select: { id: true } });
  for (const company of companies) await ensureCompanyRoles(db, company.id);

  const admins = await db.role.findMany({ where: { name: ADMIN_ROLE_NAME, isSystem: true }, select: { id: true } });
  for (const admin of admins) {
    await db.rolePermission.createMany({
      data: PERMISSION_CODES.map((permissionCode) => ({ roleId: admin.id, permissionCode })),
      skipDuplicates: true,
    });
  }
  return { createdRoles };
}

/**
 * Makes sure a company owns its copy of every default role (default permission matrix; Admin gets every
 * code) and returns the role ids by name. Companies edit their copies without affecting other companies.
 */
export async function ensureCompanyRoles(db: Db, companyId: string): Promise<Record<SystemRoleName, string>> {
  const existing = await db.role.findMany({ where: { companyId, name: { in: [...SYSTEM_ROLE_NAMES] } }, select: { id: true, name: true } });
  const ids = Object.fromEntries(existing.map((role) => [role.name, role.id])) as Partial<Record<SystemRoleName, string>>;
  for (const name of SYSTEM_ROLE_NAMES) {
    if (ids[name]) continue;
    const permissions = name === ADMIN_ROLE_NAME ? PERMISSION_CODES : SYSTEM_ROLES[name].permissions;
    const role = await db.role.create({
      data: {
        companyId,
        name,
        description: SYSTEM_ROLES[name].description,
        isSystem: true,
        permissions: { createMany: { data: permissions.map((permissionCode) => ({ permissionCode })) } },
      },
      select: { id: true },
    });
    ids[name] = role.id;
  }
  return ids as Record<SystemRoleName, string>;
}
