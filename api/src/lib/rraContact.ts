/**
 * 24-hour offline watch (CMSR-33, Test T27). Two different things can be down: the local VSDC (CMSR-30, "is it answering?")
 * and the VSDC host's own internet link to RRA. The second one is tracked here as Device.lastRraContactAt, set whenever the
 * VSDC returns 000/001 for any call: those calls are relayed to RRA, so an answer proves the host reached it.
 *
 *  - recordRraContact(): the ONE place that updates the contact time. It also lifts a sales block set by the offline limit.
 *  - installRraContactHook(): makes every VsdcClient success record contact (API and worker call it once at start-up).
 *  - blockSales(): sales stop with 423 VSDC_OFFLINE_LIMIT (requireVsdcAvailable) until the next contact.
 *  - runOfflineWatch(): the worker's 15-minute job: warning from OFFLINE_WARN_HOURS (20 h), repeated every 2 h, and the block
 *    at VSDC_OFFLINE_MAX_HOURS (24 h); admins and managers are emailed and the tills get the new status over the socket.
 */
import type { PrismaClient } from '@prisma/client';
import { OFFLINE_WATCH, VSDC_HEALTH, computeOfflineState, isVsdcSuccess } from '@cmsr/shared';
import { config } from './config.js';
import { logger } from './logger.js';
import { sendMail } from './mailer.js';
import { prisma } from './prisma.js';
import { getRedis } from './redis.js';
import { VsdcClient } from './vsdc/client.js';
import * as vsdcHealth from '../modules/vsdc/vsdcHealth.service.js';

/** True when this result code is the VSDC refusing to issue numbers because of the offline limit. */
export const isOfflineLimitCode = (code: string | null | undefined): boolean => Boolean(code) && config.VSDC_OFFLINE_LIMIT_CODES.includes((code ?? '').trim());

const THROTTLE_MS = 60_000;
const lastWrite = new Map<string, number>();

/** Publishes the device's fresh health DTO so the tills and back offices update at once (socket "vsdc.status"). */
export async function publishStatus(deviceId: string): Promise<void> {
  try {
    const dto = await vsdcHealth.status(deviceId);
    await getRedis().publish(VSDC_HEALTH.channel, JSON.stringify(dto));
  } catch (error) {
    logger.warn({ err: error }, 'could not publish the VSDC status');
  }
}

/** The VSDC host reached RRA. Lifts an offline-limit block and the warning state. Returns true when it lifted a block. */
export async function recordRraContact(deviceId: string, db: PrismaClient = prisma, now: Date = new Date(), options: { force?: boolean } = {}): Promise<boolean> {
  const previous = lastWrite.get(deviceId) ?? 0;
  if (!options.force && now.getTime() - previous < THROTTLE_MS && !(await hasOfflineState(db, deviceId))) return false;
  const before = await db.device.findUnique({ where: { id: deviceId }, select: { salesBlockedReason: true, offlineWarnedAt: true } });
  if (!before) return false;
  await db.device.update({ where: { id: deviceId }, data: { lastRraContactAt: now, offlineWarnedAt: null, salesBlockedReason: null, salesBlockedAt: null } });
  lastWrite.set(deviceId, now.getTime()); // only after a successful write: a failed one must be retried at once
  const changed = before.salesBlockedReason !== null || before.offlineWarnedAt !== null;
  if (changed) {
    logger.info({ deviceId }, 'RRA contact is back: offline warning and sales block cleared');
    await publishStatus(deviceId);
  }
  return before.salesBlockedReason !== null;
}

async function hasOfflineState(db: PrismaClient, deviceId: string): Promise<boolean> {
  const row = await db.device.findUnique({ where: { id: deviceId }, select: { salesBlockedReason: true, offlineWarnedAt: true } });
  return Boolean(row?.salesBlockedReason || row?.offlineWarnedAt);
}

/** Stops receipts for the device until RRA is reached again. */
export async function blockSales(deviceId: string, db: PrismaClient = prisma, now: Date = new Date()): Promise<void> {
  const claimed = await db.device.updateMany({ where: { id: deviceId, salesBlockedReason: null }, data: { salesBlockedReason: OFFLINE_WATCH.blockedReason, salesBlockedAt: now } });
  if (claimed.count > 0) {
    logger.warn({ deviceId }, 'sales blocked: the VSDC refuses to issue numbers (offline limit)');
    await publishStatus(deviceId);
  }
}

// ---- hook: every successful VSDC answer is RRA contact ----

type HookKey = string;
const deviceByKey = new Map<HookKey, { id: string; at: number }>();
let installed = false;

async function resolveDevice(baseUrl: string, tin: string, bhfId: string): Promise<string | null> {
  const key = `${baseUrl.replace(/\/+$/, '')}|${tin}|${bhfId}`;
  const cached = deviceByKey.get(key);
  if (cached && Date.now() - cached.at < 5 * 60_000) return cached.id;
  const device = await prisma.device.findFirst({
    where: { vsdcBaseUrl: { in: [baseUrl, baseUrl.replace(/\/+$/, ''), `${baseUrl.replace(/\/+$/, '')}/`] }, branch: { bhfId, company: { tin } } },
    select: { id: true },
  });
  if (device) deviceByKey.set(key, { id: device.id, at: Date.now() });
  return device?.id ?? null;
}

/** Wires VsdcClient so that any 000/001 answer records RRA contact. Call once at start-up (API and worker). */
export function installRraContactHook(): void {
  if (installed) return;
  installed = true;
  VsdcClient.onAnswer = (call) => {
    if (!isVsdcSuccess(call.resultCd)) return;
    void resolveDevice(call.baseUrl, call.tin, call.bhfId)
      .then((deviceId) => (deviceId ? recordRraContact(deviceId) : undefined))
      .catch((error) => logger.warn({ err: error }, 'could not record RRA contact'));
  };
}

// ---- worker job ----

export type OfflineWatchDeps = { db?: PrismaClient; /** Limit the pass to one device (tests). */ deviceId?: string; now?: () => Date; notify?: (input: { kind: 'warning' | 'blocked'; companyId: string; branchName: string; hours: number }) => Promise<void> };

async function notifyAdmins(input: { kind: 'warning' | 'blocked'; companyId: string; branchName: string; hours: number }, db: PrismaClient): Promise<void> {
  const users = await db.user.findMany({
    where: { companyId: input.companyId, active: true, email: { not: null }, role: { name: { in: ['Admin', 'Manager'] } } },
    select: { email: true },
  });
  const subject = input.kind === 'warning' ? `ERP-CMSR: no connection to RRA for ${Math.floor(input.hours)} hours (${input.branchName})` : `ERP-CMSR: sales are blocked, no connection to RRA for ${Math.floor(input.hours)} hours (${input.branchName})`;
  const text =
    input.kind === 'warning'
      ? `The VSDC computer of ${input.branchName} has had no connection to RRA for ${input.hours} hours. Connect it to the internet now: after ${config.VSDC_OFFLINE_MAX_HOURS} hours the VSDC stops issuing receipt numbers and sales are blocked.`
      : `The VSDC computer of ${input.branchName} has had no connection to RRA for ${input.hours} hours (limit ${config.VSDC_OFFLINE_MAX_HOURS} h). Sales are blocked. Connect the VSDC computer to the internet: sales resume as soon as RRA answers.`;
  for (const user of users) if (user.email) await sendMail({ to: user.email, subject, text, html: `<p>${text}</p>` }).catch((error) => logger.warn({ err: error }, 'offline warning email failed'));
}

/** One pass over every initialized device (the worker runs it every 15 minutes). */
export async function runOfflineWatch(deps: OfflineWatchDeps = {}): Promise<{ warned: number; blocked: number }> {
  const db = deps.db ?? prisma;
  const now = (deps.now ?? (() => new Date()))();
  const notify = deps.notify ?? ((input) => notifyAdmins(input, db));
  const devices = await db.device.findMany({
    where: { active: true, initializedAt: { not: null }, branch: { active: true }, ...(deps.deviceId ? { id: deps.deviceId } : {}) },
    select: { id: true, lastRraContactAt: true, offlineWarnedAt: true, salesBlockedReason: true, branch: { select: { name: true, companyId: true } } },
  });
  const result = { warned: 0, blocked: 0 };
  for (const device of devices) {
    const state = computeOfflineState({ lastContactAt: device.lastRraContactAt, warnHours: config.OFFLINE_WARN_HOURS, maxHours: config.VSDC_OFFLINE_MAX_HOURS, now });
    if (!state.warning || state.hours === null) continue;
    const input = { companyId: device.branch.companyId, branchName: device.branch.name, hours: state.hours };
    if (state.overLimit && !device.salesBlockedReason) {
      await blockSales(device.id, db, now);
      await notify({ kind: 'blocked', ...input });
      await db.device.update({ where: { id: device.id }, data: { offlineWarnedAt: now } });
      result.blocked += 1;
      continue;
    }
    // One warning per period, repeated every 2 hours while still offline.
    if (!device.offlineWarnedAt || now.getTime() - device.offlineWarnedAt.getTime() >= OFFLINE_WATCH.renotifyMs) {
      await db.device.update({ where: { id: device.id }, data: { offlineWarnedAt: now } });
      await notify({ kind: state.overLimit ? 'blocked' : 'warning', ...input });
      await publishStatus(device.id);
      result.warned += 1;
    }
  }
  return result;
}
