/**
 * `pnpm harness`: runs the real API and worker against an isolated harness database and the stateful VSDC
 * simulator, all on this machine (Postgres and Redis must be running). Refuses any non-test environment.
 *
 *   HARNESS_DATABASE_URL  default postgresql://erp:erp@localhost:5432/erp_cmsr_harness
 *   HARNESS_API_PORT      default 3200      HARNESS_VSDC_PORT  default 8189
 *   HARNESS_SEED=0        skip the demo seed
 * Then point the back office at it: API_PROXY_TARGET=http://localhost:3200 pnpm --filter @cmsr/backoffice dev
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { assertSafeHarnessEnv } from '../test/harness/guard.js';

const apiRoot = fileURLToPath(new URL('../..', import.meta.url));
const databaseUrl = process.env.HARNESS_DATABASE_URL ?? 'postgresql://erp:erp@localhost:5432/erp_cmsr_harness';
const apiPort = process.env.HARNESS_API_PORT ?? '3200';
const vsdcPort = process.env.HARNESS_VSDC_PORT ?? '8189';
const vsdcUrl = `http://localhost:${vsdcPort}`;
const dbName = new URL(databaseUrl).pathname.slice(1);

const env: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: apiPort,
  DATABASE_URL: databaseUrl,
  REDIS_URL: process.env.HARNESS_REDIS_URL ?? 'redis://localhost:6379/9',
  JWT_ACCESS_SECRET: 'harness-access-secret',
  JWT_REFRESH_SECRET: 'harness-refresh-secret',
  APP_ENCRYPTION_KEY: 'harness-encryption-key',
  CORS_ORIGINS: 'http://localhost:5173,http://localhost:5183',
  VSDC_MODE: 'mock',
  VSDC_BASE_URL: vsdcUrl,
  VSDC_TIMEOUT_MS: '10000',
  VSDC_TIN: '999991130',
  VSDC_BHF_ID: '00',
  VSDC_DEVICE_SERIAL: 'dvcv1130',
  VSDC_OFFLINE_MAX_HOURS: '24',
  VSDC_STOCK_IO_PATH: '/stock/saveStockItems',
  CIS_NAME: 'ERP-CMSR',
  CIS_VERSION: '1.0.0',
  REQUIRE_OPEN_SHIFT: 'false',
  FEATURE_SEND_ITEM_COMPOSITION: 'false',
  SMTP_HOST: '',
  VSDC_MOCK_PORT: vsdcPort,
  // Keeps simulator devices across harness restarts (the CIS keeps its initialized device in the database).
  VSDC_SIM_STATE_FILE: process.env.VSDC_SIM_STATE_FILE ?? `${apiRoot}.vsdc-sim-${dbName}.json`,
};
assertSafeHarnessEnv({ DATABASE_URL: databaseUrl, VSDC_BASE_URL: vsdcUrl, VSDC_MODE: env.VSDC_MODE, NODE_ENV: env.NODE_ENV });

const admin = new URL(databaseUrl);
admin.pathname = '/postgres';
const server = new PrismaClient({ datasourceUrl: admin.toString() });
if ((await server.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${dbName}`).length === 0) {
  await server.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
}
await server.$disconnect();
execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'], { cwd: apiRoot, env, stdio: 'inherit' });
if (process.env.HARNESS_SEED !== '0') {
  // The demo device points at the simulator.
  execFileSync('pnpm', ['exec', 'tsx', 'src/scripts/seed-demo.ts'], { cwd: apiRoot, env, stdio: 'inherit' });
}

const children: ChildProcess[] = [];
function start(name: string, script: string) {
  const child = spawn('pnpm', ['exec', 'tsx', script], { cwd: apiRoot, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = (chunk: Buffer) => chunk.toString().split('\n').filter(Boolean).map((line) => `[${name}] ${line}`).join('\n');
  child.stdout?.on('data', (chunk: Buffer) => console.log(prefix(chunk)));
  child.stderr?.on('data', (chunk: Buffer) => console.error(prefix(chunk)));
  child.on('exit', (code) => {
    console.error(`[${name}] exited with ${code}`);
    shutdown(code ?? 1);
  });
  children.push(child);
}
let stopping = false;
function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exit(code);
}
process.once('SIGINT', () => shutdown(0));
process.once('SIGTERM', () => shutdown(0));

start('vsdc-sim', 'src/vsdc-mock/server.ts');
start('api', 'src/server.ts');
start('worker', 'src/worker/index.ts');
console.log(`Harness: API http://localhost:${apiPort}/api/v1/health · VSDC simulator ${vsdcUrl}/__sim/state · DB ${dbName}`);
