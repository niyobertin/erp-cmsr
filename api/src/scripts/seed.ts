/**
 * `pnpm db:seed` — seeds permission codes, the six default roles and tax types A-D (idempotent).
 * Development only: when SEED_ADMIN_PASSWORD is set, also creates an Admin user (if missing)
 * named SEED_ADMIN_USERNAME (default "admin"), assigned to the branch SEED_ADMIN_BRANCH_ID if given.
 */
import { PrismaClient } from '@prisma/client';
import { ADMIN_ROLE_NAME } from '@cmsr/shared';
import { createUser } from '../lib/authService.js';
import { seedRolesAndPermissions } from '../modules/roles/roles.seed.js';
import { seedTaxRates } from '../modules/settings/settings.seed.js';

const db = new PrismaClient();

async function main() {
  const { createdRoles } = await seedRolesAndPermissions(db);
  console.log(createdRoles.length ? `Created roles: ${createdRoles.join(', ')}` : 'Roles already present');
  await seedTaxRates(db);
  console.log('Tax rates A-D present');

  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) return;
  if (process.env.NODE_ENV === 'production') throw new Error('SEED_ADMIN_PASSWORD is for development only');

  const username = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  // The default-role template: the setup wizard (POST /companies) moves the admin to their company's copy.
  const adminRole = await db.role.findFirstOrThrow({ where: { name: ADMIN_ROLE_NAME, companyId: null } });
  const user = (await db.user.findUnique({ where: { username } })) ?? (await createUser({ username, password, roleId: adminRole.id }));
  const branchId = process.env.SEED_ADMIN_BRANCH_ID;
  if (branchId) {
    await db.userBranch.upsert({ where: { userId_branchId: { userId: user.id, branchId } }, create: { userId: user.id, branchId }, update: {} });
  }
  console.log(`Admin user "${username}" is ready`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
