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
  /** CMSR-33: when the VSDC host last reached RRA (any 000/001 answer); null = never recorded. */
  lastRraContactAt?: string | null;
  /** Hours since that contact (1 decimal); null when unknown. */
  hoursSinceRraContact?: number | null;
  /** True from OFFLINE_WARN_HOURS (20 h) without RRA contact: "connect the VSDC computer to the internet". */
  offlineWarning?: boolean;
  /** Hours left before the 24-hour rule blocks sales; null when not offline or already blocked. */
  hoursUntilBlock?: number | null;
  /** 'RRA_OFFLINE_24H' while sales are blocked by the offline limit; cleared by the next RRA contact. */
  salesBlockedReason?: string | null;
};

/** CMSR-33 24-hour offline watch. */
export const OFFLINE_WATCH = {
  blockedReason: 'RRA_OFFLINE_24H',
  /** The warning is repeated this often while the host stays offline. */
  renotifyMs: 2 * 3_600_000,
  /** The worker checks every 15 minutes. */
  intervalMs: 15 * 60_000,
} as const;

/** Hours offline, warning and time left, from the last RRA contact. Pure: the API and the worker share it. */
export function computeOfflineState(input: {
  lastContactAt: Date | string | null;
  warnHours: number;
  maxHours: number;
  now?: Date;
}): { hours: number | null; warning: boolean; overLimit: boolean; hoursUntilBlock: number | null } {
  if (!input.lastContactAt) return { hours: null, warning: false, overLimit: false, hoursUntilBlock: null };
  const now = input.now ?? new Date();
  const hours = Math.max(0, (now.getTime() - new Date(input.lastContactAt).getTime()) / 3_600_000);
  const overLimit = hours >= input.maxHours;
  return {
    hours: Math.round(hours * 10) / 10,
    warning: hours >= input.warnHours,
    overLimit,
    hoursUntilBlock: hours >= input.warnHours && !overLimit ? Math.round((input.maxHours - hours) * 10) / 10 : null,
  };
}
