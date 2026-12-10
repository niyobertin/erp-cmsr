/**
 * Prepares the test database once per run: creates it if missing, applies migrations and seeds roles.
 * Uses TEST_DATABASE_URL (default postgresql://erp:erp@localhost:5432/erp_cmsr_test). Never the dev DB.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { seedRolesAndPermissions } from '../modules/roles/roles.seed.js';
import { seedTaxRates } from '../modules/settings/settings.seed.js';
import { assertSafeHarnessEnv } from './harness/guard.js';

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://erp:erp@localhost:5432/erp_cmsr_test';
  assertSafeHarnessEnv({ DATABASE_URL: url, VSDC_MODE: process.env.VSDC_MODE, NODE_ENV: process.env.NODE_ENV });
  const target = new URL(url);
  const dbName = target.pathname.slice(1);
  if (!/^[a-z0-9_]+$/i.test(dbName)) throw new Error(`Unexpected test database name: ${dbName}`);

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const server = new PrismaClient({ datasourceUrl: admin.toString() });
  const exists = await server.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
  if (exists.length === 0) await server.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
  await server.$disconnect();

  const apiRoot = fileURLToPath(new URL('../..', import.meta.url));
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], {
    cwd: apiRoot,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });

  const db = new PrismaClient({ datasourceUrl: url });
  await seedRolesAndPermissions(db);
  await seedTaxRates(db);
  await db.$disconnect();
}
