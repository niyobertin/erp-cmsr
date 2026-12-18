import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { plan, type Task } from './startAll.js';

const { prepare, defaults, tasks } = plan(process.env);
Object.assign(process.env, defaults);
const say = (text: string) => console.log(`[start-all] ${text}`);
const node = (file: string, extra: Record<string, string | undefined> = {}) => ({ command: process.execPath, args: ['--import', 'tsx', file], env: { ...process.env, ...extra } });

if (prepare) {
  say('upgrading the database');
  for (const step of [
    { command: 'pnpm', args: ['exec', 'prisma', 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'] },
    { command: process.execPath, args: ['--import', 'tsx', 'src/scripts/seed.ts'] },
  ]) {
    const done = spawnSync(step.command, step.args, { stdio: 'inherit', env: process.env });
    if (done.status !== 0) {
      say(`${step.args.join(' ')} failed`);
      process.exit(done.status ?? 1);
    }
  }
}

const running = new Map<string, ChildProcess>();
let stopping = false;

function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of running.values()) child.kill('SIGTERM');
  // A process that has not ended after a few seconds is forced to, so the container never hangs on shutdown.
  setTimeout(() => {
    for (const child of running.values()) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    process.exit(code);
  }, 6_000).unref();
  const check = setInterval(() => {
    if ([...running.values()].every((child) => child.exitCode !== null || child.signalCode !== null)) process.exit(code);
  }, 200);
  check.unref();
}

function start(task: Task): void {
  const { command, args, env } = node(task.file, task.env);
  const child = spawn(command, args, { stdio: 'inherit', env });
  running.set(task.name, child);
  say(`${task.name} started`);
  child.on('exit', (code, signal) => {
    if (stopping) return;
    say(`${task.name} stopped (${signal ?? code})`);
    if (task.restart) setTimeout(() => !stopping && start(task), 5_000);
    else stop(code ?? 1); // the API is the service: when it ends, the container ends and is restarted by its host
  });
}

process.once('SIGTERM', () => stop(0));
process.once('SIGINT', () => stop(0));
for (const task of tasks) start(task);
