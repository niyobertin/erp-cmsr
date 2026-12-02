/**
 * VSDC health (CMSR-30, RRA #16 / #22, test T11). The worker pings every initialized device's VSDC;
 * the API and the tills read the resulting status. When it is BLOCKED no receipt of any type
 * (NS/NR/CS/CR/TS/TR/PS) may be issued.
 */
export const VSDC_STATUSES = ['OK', 'DEGRADED', 'BLOCKED'] as const;
export type VsdcStatus = (typeof VSDC_STATUSES)[number];

export const VSDC_HEALTH = {
  /** Consecutive failed checks that block sales. */
  blockAfterFailures: 3,
  /** A device whose last successful check is older than this is BLOCKED, even with no recorded failures. */
  staleAfterMs: 3 * 60_000,
  /** Redis pub/sub channel the worker publishes status changes on. */
  channel: 'vsdc.status',
  /** socket.io namespace and event the API relays them on. Clients join one room per branch. */
  namespace: '/events',
  event: 'vsdc.status',
  /** Redis hash holding a device's failures / status / since / checkedAt. */
  redisKey: (deviceId: string) => `vsdc:health:${deviceId}`,
  branchRoom: (branchId: string) => `branch:${branchId}`,
} as const;

/**
 * OK when the last check succeeded; DEGRADED after 1–2 consecutive failures; BLOCKED after 3 or more,
 * or when the last success is older than 3 minutes (or there never was one): a silent worker must not
 * keep tills selling.
 */
export function computeVsdcStatus(input: {
  failures: number;
  lastOkAt: Date | string | null;
  now?: Date;
}): VsdcStatus {
  const now = input.now ?? new Date();
  if (input.failures >= VSDC_HEALTH.blockAfterFailures) return 'BLOCKED';
  if (!input.lastOkAt) return 'BLOCKED';
  const lastOk = new Date(input.lastOkAt).getTime();
  if (now.getTime() - lastOk > VSDC_HEALTH.staleAfterMs) return 'BLOCKED';
  return input.failures > 0 ? 'DEGRADED' : 'OK';
}

/** GET /api/v1/vsdc/health and the "vsdc.status" socket event. */
export type VsdcHealthDto = {
  deviceId: string;
  branchId: string;
  status: VsdcStatus;
  /** Last successful check. */
  lastOkAt: string | null;
  /** Consecutive failed checks. */
  failures: number;
  /** When the current status started. */
  since: string | null;
  /** When the device was last checked. */
  checkedAt: string | null;
};
