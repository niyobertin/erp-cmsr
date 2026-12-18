/**
 * One command for a small deployment (a single container, for example one Render service): the API, the worker and,
 * for testing, the pretend VSDC, each as its own process. `pnpm --filter @cmsr/api start:all` runs src/scripts/start-all.ts.
 *
 *   START_WORKER=true        (default) run the worker: VSDC health checks, delivery to RRA, syncs
 *   START_VSDC_MOCK=false    run the pretend VSDC on VSDC_MOCK_PORT (default 8089); VSDC_BASE_URL then defaults to it
 *   RUN_MIGRATIONS=true      (default) upgrade the database and add roles and tax types before starting
 */
export type Env = Record<string, string | undefined>;
export type Task = { name: string; file: string; env: Env; restart: boolean };

const flag = (value: string | undefined, fallback: boolean) => (value === undefined || value === '' ? fallback : value.toLowerCase() === 'true');

export function mockPort(env: Env): string {
  return env.VSDC_MOCK_PORT && env.VSDC_MOCK_PORT !== '' ? env.VSDC_MOCK_PORT : '8089';
}

/** The processes to keep running. The API is the one whose end ends everything. */
export function plan(env: Env): { prepare: boolean; defaults: Env; tasks: Task[] } {
  const mock = flag(env.START_VSDC_MOCK, false);
  // Settings every process needs, filled in when the person did not give them.
  const defaults: Env = mock && !env.VSDC_BASE_URL ? { VSDC_BASE_URL: `http://127.0.0.1:${mockPort(env)}` } : {};
  const tasks: Task[] = [];
  if (mock) tasks.push({ name: 'vsdc-mock', file: 'src/vsdc-mock/server.ts', env: { VSDC_MOCK_PORT: mockPort(env) }, restart: true });
  tasks.push({ name: 'api', file: 'src/server.ts', env: {}, restart: false });
  if (flag(env.START_WORKER, true)) tasks.push({ name: 'worker', file: 'src/worker/index.ts', env: {}, restart: true });
  return { prepare: flag(env.RUN_MIGRATIONS, true), defaults, tasks };
}
