/**
 * Background worker (`pnpm --filter @cmsr/api worker`). Same environment as the API.
 *  - VSDC health checks every VSDC_HEALTH_INTERVAL_MS (CMSR-30)
 *  - every OUTBOX_POLL_MS: re-send receipts the VSDC did not answer (same number, stored request), then
 *    ordered outbox delivery (CMSR-31): saveItems, saveStockItems → saveStockMaster…
 *  - incoming purchases from RRA every 15 minutes per branch (CMSR-62)
 *  - customs import declarations every hour per branch (CMSR-66)
 *  - stock movements RRA lists for each branch (inter-branch transfers seen on RRA) every 15 minutes (CMSR-46)
 *  - RRA syncs: on request (BullMQ queue "rra-sync"), codes + item classes daily, notices + branches hourly
 *  - proforma expiry after each Kigali midnight (CMSR-54)
 *  - 24-hour offline watch every 15 minutes (CMSR-33)
 *  - nightly encrypted backup + off-site copy, weekly restore test (CMSR-82)
 * Each loop waits for its previous run to finish, so runs never overlap within a process; the outbox
 * also holds a per-device advisory lock, so several workers can run side by side.
 */
import { requireTin } from '../lib/tin.js';
import { JOB_QUEUES, NOTICES, OFFLINE_WATCH, OUTBOX, addDaysIso, kigaliDayStart, toKigaliIsoDate, type RraSyncJob } from '@cmsr/shared';
import { Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { installRraContactHook, runOfflineWatch } from '../lib/rraContact.js';
import { runScheduled as runScheduledBackups } from '../modules/backups/backups.service.js';
import {
  CUSTOMER_SOURCE_TYPE,
  ITEM_SOURCE_TYPE,
  PURCHASE_SOURCE_TYPE,
  IMPORT_SOURCE_TYPE,
  markImportFailed,
  markImportSent,
  STOCK_MOVEMENT_SOURCE_TYPE,
  USER_SOURCE_TYPE,
  VsdcClient,
  createPrismaOutboxDeps,
  devicesWithDueRows,
  expireOpenProformas,
  findSyncDevice,
  listCompanySyncDevices,
  markCustomerFailed,
  markCustomerSent,
  markItemFailed,
  markItemSent,
  markPurchaseFailed,
  markPurchaseSent,
  markStockMovementFailed,
  markStockMovementSent,
  markUserSyncedToRra,
  processDeviceOutbox,
  reconcileUnansweredReceipts,
  registerOnDead,
  registerOnSent,
  syncBranchesFromRra,
  syncCodes,
  syncItemClasses,
  syncNotices,
  syncIncomingPurchases,
  syncImports,
  syncTransfersSeen,
  type SyncDevice,
} from '../jobs.js';
import { checkAllDevices } from './health.js';

const HOUR = 60 * 60_000;
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
redis.on('error', (error) => logger.warn({ err: error }, 'Worker Redis error'));
const timers = new Set<NodeJS.Timeout>();
let stopping = false;

/** Runs `task` now and then `delay()` ms after each run ends. Errors are logged, never fatal. */
function loop(name: string, delay: () => number, task: () => Promise<unknown>): void {
  const run = async () => {
    try {
      await task();
    } catch (error) {
      logger.error({ err: error, job: name }, 'worker job failed');
    }
    if (stopping) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      void run();
    }, Math.max(1_000, delay()));
    timers.add(timer);
  };
  void run();
}

const client = (device: SyncDevice) =>
  new VsdcClient({ baseUrl: device.vsdcBaseUrl, tin: device.tin, bhfId: device.bhfId, timeoutMs: config.VSDC_TIMEOUT_MS });

registerOnSent(USER_SOURCE_TYPE, markUserSyncedToRra);
registerOnSent(ITEM_SOURCE_TYPE, markItemSent);
registerOnDead(ITEM_SOURCE_TYPE, markItemFailed);
registerOnSent(STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementSent);
registerOnDead(STOCK_MOVEMENT_SOURCE_TYPE, markStockMovementFailed);
registerOnSent(CUSTOMER_SOURCE_TYPE, markCustomerSent);
registerOnDead(CUSTOMER_SOURCE_TYPE, markCustomerFailed);
registerOnSent(PURCHASE_SOURCE_TYPE, markPurchaseSent);
registerOnDead(PURCHASE_SOURCE_TYPE, markPurchaseFailed);
registerOnSent(IMPORT_SOURCE_TYPE, markImportSent);
registerOnDead(IMPORT_SOURCE_TYPE, markImportFailed);

const outboxDeps = createPrismaOutboxDeps(prisma, {
  timeoutMs: config.VSDC_TIMEOUT_MS,
  notifyDead: async (event) => {
    await redis.publish(OUTBOX.deadChannel, JSON.stringify(event));
  },
});

async function runOutbox(): Promise<void> {
  // Receipts the VSDC did not answer come first: they hold the device's counter order.
  const receipts = await reconcileUnansweredReceipts();
  if (receipts.finished || receipts.failed) logger.info(receipts, 'unanswered receipts re-sent');
  for (const deviceId of await devicesWithDueRows(prisma)) {
    const result = await processDeviceOutbox(deviceId, outboxDeps);
    if (result.sent || result.failed || result.dead) logger.info({ deviceId, ...result }, 'outbox run');
  }
}

async function runRraSync(job: RraSyncJob): Promise<void> {
  const device = await findSyncDevice(prisma, job.deviceId ? { deviceId: job.deviceId } : {});
  if (!device) return;
  if (job.kind === 'codes') await syncCodes(prisma, client(device));
  else await syncItemClasses(prisma, client(device));
}

async function runCompanySyncs(): Promise<void> {
  for (const device of await listCompanySyncDevices(prisma)) {
    try {
      await syncNotices(prisma, client(device), {
        companyId: device.companyId,
        onNewNotice: async (event) => {
          await redis.publish(NOTICES.channel, JSON.stringify(event));
        },
      });
      await syncBranchesFromRra(prisma, client(device), { companyId: device.companyId, tin: device.tin });
    } catch (error) {
      logger.warn({ err: error, companyId: device.companyId }, 'company sync failed');
    }
  }
}

const rraWorker = new Worker<RraSyncJob>(JOB_QUEUES.rraSync, (job) => runRraSync(job.data), {
  connection: new Redis(config.REDIS_URL, { maxRetriesPerRequest: null }),
});
rraWorker.on('failed', (job, error) => logger.warn({ err: error, job: job?.data }, 'RRA sync job failed'));

loop('vsdc-health', () => config.VSDC_HEALTH_INTERVAL_MS, () =>
  checkAllDevices({ db: prisma, redis, timeoutMs: config.VSDC_HEALTH_TIMEOUT_MS, retryMs: config.VSDC_HEALTH_RETRY_MS }),
);
loop('outbox', () => config.OUTBOX_POLL_MS, runOutbox);
loop('rra-company-sync', () => HOUR, runCompanySyncs);
// Incoming purchases from other VSDC taxpayers, per initialized branch device, every 15 minutes (CMSR-62).
loop('rra-incoming-purchases', () => 15 * 60_000, async () => {
  const devices = await prisma.device.findMany({
    where: { active: true, initializedAt: { not: null }, branch: { active: true } },
    select: { id: true, vsdcBaseUrl: true, branchId: true, branch: { select: { bhfId: true, companyId: true, company: { select: { tin: true } } } } },
  });
  const seen = new Set<string>();
  for (const device of devices) {
    if (seen.has(device.branchId)) continue;
    seen.add(device.branchId);
    try {
      await syncIncomingPurchases(prisma, client({ id: device.id, vsdcBaseUrl: device.vsdcBaseUrl, tin: requireTin(device.branch.company.tin), bhfId: device.branch.bhfId }), {
        companyId: device.branch.companyId,
        branchId: device.branchId,
      });
    } catch (error) {
      logger.warn({ err: error, branchId: device.branchId }, 'incoming purchases sync failed');
    }
  }
});
// Inter-branch transfers RRA lists for a branch, every 15 minutes (CMSR-46): informs the receiving screen.
loop('rra-stock-moves', () => 15 * 60_000, async () => {
  const devices = await prisma.device.findMany({
    where: { active: true, initializedAt: { not: null }, branch: { active: true } },
    select: { id: true, vsdcBaseUrl: true, branchId: true, branch: { select: { bhfId: true, companyId: true, company: { select: { tin: true } } } } },
  });
  const seen = new Set<string>();
  for (const device of devices) {
    if (seen.has(device.branchId)) continue;
    seen.add(device.branchId);
    try {
      await syncTransfersSeen(prisma, client({ id: device.id, vsdcBaseUrl: device.vsdcBaseUrl, tin: requireTin(device.branch.company.tin), bhfId: device.branch.bhfId }), {
        companyId: device.branch.companyId,
        branchId: device.branchId,
      });
    } catch (error) {
      logger.warn({ err: error, branchId: device.branchId }, 'stock transfers sync failed');
    }
  }
});
// Customs import declarations, hourly per initialized branch device (CMSR-66).
loop('rra-imports', () => HOUR, async () => {
  const devices = await prisma.device.findMany({
    where: { active: true, initializedAt: { not: null }, branch: { active: true } },
    select: { id: true, vsdcBaseUrl: true, branchId: true, branch: { select: { bhfId: true, companyId: true, company: { select: { tin: true } } } } },
  });
  const seen = new Set<string>();
  for (const device of devices) {
    if (seen.has(device.branchId)) continue;
    seen.add(device.branchId);
    try {
      await syncImports(prisma, client({ id: device.id, vsdcBaseUrl: device.vsdcBaseUrl, tin: requireTin(device.branch.company.tin), bhfId: device.branch.bhfId }), {
        companyId: device.branch.companyId,
        branchId: device.branchId,
      });
    } catch (error) {
      logger.warn({ err: error, branchId: device.branchId }, 'import declarations sync failed');
    }
  }
});
loop('rra-daily-sync', () => 24 * HOUR, async () => {
  await runRraSync({ kind: 'codes', reason: 'schedule' });
  await runRraSync({ kind: 'itemClasses', reason: 'schedule' });
});
loop('proforma-expiry', () => kigaliDayStart(addDaysIso(toKigaliIsoDate(), 1)).getTime() - Date.now(), async () => {
  const expired = await expireOpenProformas(prisma);
  if (expired > 0) logger.info({ count: expired }, 'expired proformas');
});

// Nightly encrypted backup (once per Kigali day after BACKUP_HOUR) and the weekly restore test (CMSR-82).
loop('backups', () => HOUR, async () => {
  const done = await runScheduledBackups();
  if (done.backup || done.restoreTest) logger.info(done, 'scheduled backup run');
});

// 24-hour offline watch (CMSR-33): warn at OFFLINE_WARN_HOURS without RRA contact, block at VSDC_OFFLINE_MAX_HOURS.
installRraContactHook();
loop('offline-watch', () => OFFLINE_WATCH.intervalMs, async () => {
  const done = await runOfflineWatch();
  if (done.warned || done.blocked) logger.warn(done, 'offline watch');
});

logger.info('worker started');

async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  for (const timer of timers) clearTimeout(timer);
  await rraWorker.close().catch(() => undefined);
  redis.disconnect();
  await prisma.$disconnect().catch(() => undefined);
}
process.once('SIGINT', () => void stop());
process.once('SIGTERM', () => void stop());
