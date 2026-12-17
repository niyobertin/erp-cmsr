import { VSDC_HEALTH, computeOfflineState, computeVsdcStatus, type VsdcHealthDto, OFFLINE_WATCH } from '@cmsr/shared';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { getRedis } from '../../lib/redis.js';

type RedisState = { failures: number; since: string | null; checkedAt: string | null };

async function readState(deviceId: string): Promise<RedisState> {
  try {
    const raw = await getRedis().hgetall(VSDC_HEALTH.redisKey(deviceId));
    return { failures: Number(raw.failures ?? 0) || 0, since: raw.since || null, checkedAt: raw.checkedAt || null };
  } catch (error) {
    // Without Redis the status still follows lastHealthOkAt (BLOCKED once it is older than 3 minutes).
    logger.warn({ err: error }, 'VSDC health state unavailable from Redis');
    return { failures: 0, since: null, checkedAt: null };
  }
}

/**
 * Current VSDC status of a device: OK / DEGRADED (1–2 consecutive failures) / BLOCKED (3+ failures,
 * or no successful check in the last 3 minutes). Failures come from Redis (written by the worker's
 * vsdc-health job); lastHealthOkAt comes from the database.
 */
export async function status(deviceId: string): Promise<VsdcHealthDto> {
  const device = await prisma.device.findUnique({
    where: { id: deviceId },
    select: { id: true, branchId: true, lastHealthOkAt: true, lastRraContactAt: true, salesBlockedReason: true },
  });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  const state = await readState(deviceId);
  const offline = computeOfflineState({ lastContactAt: device.lastRraContactAt, warnHours: config.OFFLINE_WARN_HOURS, maxHours: config.VSDC_OFFLINE_MAX_HOURS });
  // The 24-hour rule holds from the moment it is reached, not only once the worker's 15-minute watch has stored it.
  const blockedReason = device.salesBlockedReason ?? (offline.overLimit ? OFFLINE_WATCH.blockedReason : null);
  return {
    deviceId: device.id,
    branchId: device.branchId,
    status: computeVsdcStatus({ failures: state.failures, lastOkAt: device.lastHealthOkAt }),
    lastOkAt: device.lastHealthOkAt?.toISOString() ?? null,
    failures: state.failures,
    since: state.since,
    checkedAt: state.checkedAt,
    lastRraContactAt: device.lastRraContactAt?.toISOString() ?? null,
    hoursSinceRraContact: offline.hours,
    offlineWarning: offline.warning || blockedReason !== null,
    hoursUntilBlock: blockedReason ? null : offline.hoursUntilBlock,
    salesBlockedReason: blockedReason,
  };
}

/** The initialized, active device of a branch (the one sales use), or null. */
export async function branchDeviceId(branchId: string): Promise<string | null> {
  const device = await prisma.device.findFirst({
    where: { branchId, active: true, initializedAt: { not: null } },
    select: { id: true },
    orderBy: { initializedAt: 'asc' },
  });
  return device?.id ?? null;
}
