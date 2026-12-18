/**
 * VSDC health check (CMSR-30, RRA #16 / #22, test T11). Pings each initialized device's VSDC with a cheap
 * POST /code/selectCodes (lastReqDt = now, which answers 001). 000/001 is healthy; a timeout, network error,
 * HTTP error or any other result code is a failure.
 *
 * Failures are counted in Redis (VSDC_HEALTH.redisKey). While failing, the device is re-checked up to the
 * block threshold in the same run, so a stopped VSDC is BLOCKED within one run instead of three. Status
 * changes are published on VSDC_HEALTH.channel; the API relays them to the tills (socket "vsdc.status").
 */
import type { PrismaClient } from '@prisma/client';
import { VSDC_HEALTH, computeVsdcStatus, toVsdcDateTime, type VsdcHealthDto, type VsdcStatus } from '@cmsr/shared';
import { VsdcClient } from '../lib/vsdc/client.js';

export type HealthDevice = { id: string; branchId: string; vsdcBaseUrl: string; tin: string; bhfId: string };

export interface HealthRedis {
  hgetall(key: string): Promise<Record<string, string>>;
  hset(key: string, values: Record<string, string>): Promise<unknown>;
  publish(channel: string, message: string): Promise<unknown>;
}

export type HealthDeps = {
  db: PrismaClient;
  redis: HealthRedis;
  timeoutMs: number;
  retryMs: number;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
};

const SELECT_CODES_PATH = '/code/selectCodes';

/** Every active, initialized device of an active branch. */
export async function listHealthDevices(db: PrismaClient): Promise<HealthDevice[]> {
  const devices = await db.device.findMany({
    where: { active: true, initializedAt: { not: null }, branch: { active: true } },
    select: { id: true, branchId: true, vsdcBaseUrl: true, branch: { select: { bhfId: true, company: { select: { tin: true } } } } },
  });
  return devices.filter((device) => device.branch.company.tin).map((device) => ({
    id: device.id,
    branchId: device.branchId,
    vsdcBaseUrl: device.vsdcBaseUrl,
    tin: device.branch.company.tin as string,
    bhfId: device.branch.bhfId,
  }));
}

async function ping(device: HealthDevice, deps: HealthDeps, now: Date): Promise<boolean> {
  const client = new VsdcClient({
    baseUrl: device.vsdcBaseUrl,
    tin: device.tin,
    bhfId: device.bhfId,
    timeoutMs: deps.timeoutMs,
    retries: 0,
    fetchImpl: deps.fetchImpl,
  });
  try {
    const response = await client.call(SELECT_CODES_PATH, { lastReqDt: toVsdcDateTime(now) });
    return response.resultCd === '000' || response.resultCd === '001';
  } catch {
    return false;
  }
}

/** Checks one device; returns its status after the run. */
export async function checkDevice(device: HealthDevice, deps: HealthDeps): Promise<VsdcStatus> {
  const clock = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const key = VSDC_HEALTH.redisKey(device.id);
  const stored = await deps.redis.hgetall(key);
  const previousStatus = (stored.status as VsdcStatus | undefined) ?? null;
  let failures = Number(stored.failures ?? 0) || 0;
  const row = await deps.db.device.findUniqueOrThrow({ where: { id: device.id }, select: { lastHealthOkAt: true } });
  let lastOkAt = row.lastHealthOkAt;

  // Already blocked: one check per run. Otherwise retry until healthy or blocked.
  let attemptsLeft = failures >= VSDC_HEALTH.blockAfterFailures ? 1 : VSDC_HEALTH.blockAfterFailures - failures;
  for (;;) {
    const now = clock();
    if (await ping(device, deps, now)) {
      failures = 0;
      lastOkAt = now;
      await deps.db.device.update({ where: { id: device.id }, data: { lastHealthOkAt: now } });
      break;
    }
    failures += 1;
    attemptsLeft -= 1;
    if (attemptsLeft <= 0) break;
    await sleep(deps.retryMs);
  }

  const checkedAt = clock();
  const status = computeVsdcStatus({ failures, lastOkAt, now: checkedAt });
  const since = status === previousStatus && stored.since ? stored.since : checkedAt.toISOString();
  await deps.redis.hset(key, { failures: String(failures), status, since, checkedAt: checkedAt.toISOString() });
  if (status !== previousStatus) {
    const dto: VsdcHealthDto = {
      deviceId: device.id,
      branchId: device.branchId,
      status,
      lastOkAt: lastOkAt?.toISOString() ?? null,
      failures,
      since,
      checkedAt: checkedAt.toISOString(),
    };
    await deps.redis.publish(VSDC_HEALTH.channel, JSON.stringify(dto));
  }
  return status;
}

/** Checks every device in parallel; a failing device never stops the others. */
export async function checkAllDevices(deps: HealthDeps): Promise<Map<string, VsdcStatus>> {
  const devices = await listHealthDevices(deps.db);
  const results = await Promise.allSettled(devices.map(async (device) => [device.id, await checkDevice(device, deps)] as const));
  return new Map(results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])));
}
