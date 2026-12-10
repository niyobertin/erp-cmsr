/**
 * Fail-fast guard for tests and the local harness: they must never touch a production database or a real
 * VSDC. A database is accepted only on a local or compose host and with "test" or "harness" in its name;
 * the VSDC only on a local/compose host (the simulator). VSDC_MODE=production or NODE_ENV=production stops it.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres', 'postgres-harness', 'vsdc-sim', 'redis']);

export type HarnessEnv = { DATABASE_URL?: string; VSDC_BASE_URL?: string; VSDC_MODE?: string; NODE_ENV?: string };

export function harnessEnvProblems(env: HarnessEnv): string[] {
  const problems: string[] = [];
  if (env.NODE_ENV === 'production') problems.push('NODE_ENV is production');
  if (env.VSDC_MODE === 'production') problems.push('VSDC_MODE is production');
  try {
    const db = new URL(env.DATABASE_URL ?? '');
    const name = db.pathname.slice(1);
    if (!LOCAL_HOSTS.has(db.hostname)) problems.push(`database host ${db.hostname} is not local`);
    if (!/(test|harness)/i.test(name)) problems.push(`database ${name || '(none)'} is not a test or harness database`);
  } catch {
    problems.push('DATABASE_URL is missing or invalid');
  }
  if (env.VSDC_BASE_URL !== undefined) {
    try {
      const vsdc = new URL(env.VSDC_BASE_URL);
      if (!LOCAL_HOSTS.has(vsdc.hostname)) problems.push(`VSDC ${vsdc.hostname} is not the local simulator`);
    } catch {
      problems.push('VSDC_BASE_URL is invalid');
    }
  }
  return problems;
}

export function assertSafeHarnessEnv(env: HarnessEnv): void {
  const problems = harnessEnvProblems(env);
  if (problems.length) throw new Error(`Refusing to run against a non-test environment: ${problems.join('; ')}`);
}
