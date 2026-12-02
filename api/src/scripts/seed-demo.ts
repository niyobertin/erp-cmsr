/**
 * `pnpm db:seed:demo` — development only. Runs the base seed (permissions, roles, tax rates), then adds
 * a demo company, two branches, a device and one login per role. Credentials: docs/dev/seed-credentials.md.
 * It also fills each demo branch with dashboard business data (items, sales, purchases, expenses, cash).
 * - DEMO_BUSINESS_TINS=123456789,987654321 also fills every active branch of those companies.
 * - `-- --reset-business` deletes and regenerates the business data (dates move to the current month).
 */
import { PrismaClient } from '@prisma/client';
import { seedRolesAndPermissions } from '../modules/roles/roles.seed.js';
import { seedTaxRates } from '../modules/settings/settings.seed.js';
import { seedDemoBusiness } from './demoBusiness.js';
import { seedDemo } from './demoSeed.js';

const db = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new Error('db:seed:demo is for development only');
  await seedRolesAndPermissions(db);
  await seedTaxRates(db);
  const { users, companyId } = await seedDemo(db, {
    password: process.env.SEED_DEMO_PASSWORD,
    vsdcBaseUrl: process.env.VSDC_BASE_URL,
  });
  const reset = process.argv.includes('--reset-business');
  const extraTins = (process.env.DEMO_BUSINESS_TINS ?? '')
    .split(',')
    .map((tin) => tin.trim())
    .filter(Boolean);
  const branches = await db.branch.findMany({
    where: { active: true, OR: [{ companyId }, { company: { tin: { in: extraTins } } }] },
    include: { company: { select: { legalName: true } } },
  });
  for (const branch of branches) {
    const result = await seedDemoBusiness(
      db,
      { companyId: branch.companyId, branchId: branch.id },
      { reset },
    );
    console.log(
      `Business data for ${branch.company.legalName} / ${branch.bhfId} ${branch.name}: ${result}`,
    );
  }
  console.log(`Demo company, branches 00/01 and device dvcv1130 ready.`);
  console.log(`Demo users (password and PIN in docs/dev/seed-credentials.md): ${users.join(', ')}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
