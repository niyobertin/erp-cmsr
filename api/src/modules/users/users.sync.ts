/**
 * Backup of user accounts to RRA (CMSR-24): POST /branches/saveBrancheUsers through the outbox.
 *
 * Every create, update and password reset queues one message per branch of the user that has an
 * initialized device, in the same transaction as the change. The worker adds `tin` and `bhfId` (the
 * device's). A branch the user was removed from receives the account with useYn "N", so RRA never
 * keeps an active account that no longer works here. Users are never deleted (RRA rule §5.14).
 *
 * `pwd` carries the stored argon2id hash, never the plain password. The issue asks to confirm with RRA
 * what they expect in this field (spec: CHAR 255; an argon2id hash is ~97 characters).
 */
import type { Prisma } from '@prisma/client';
import type { UserRraSync } from '@cmsr/shared';
import { enqueue } from '../../lib/outbox/outbox.service.js';
import { SAVE_BRANCH_USERS_PATH, USER_SOURCE_TYPE } from './users.onSent.js';

export { SAVE_BRANCH_USERS_PATH, USER_SOURCE_TYPE, markUserSyncedToRra } from './users.onSent.js';

type Tx = Prisma.TransactionClient;

/** saveBrancheUsers body without tin / bhfId (added by the worker from the device). */
export type SaveBranchUserPayload = {
  userId: string;
  userNm: string;
  pwd: string;
  adrs: null;
  cntc: string | null;
  authCd: string | null;
  remark: null;
  useYn: 'Y' | 'N';
  regrNm: string;
  regrId: string;
  modrNm: string;
  modrId: string;
};

export type SyncUser = {
  id: string;
  username: string;
  fullName: string | null;
  phone: string | null;
  passwordHash: string;
  active: boolean;
  role: { name: string } | null;
};
export type Actor = { username: string; fullName: string | null };

export function toSaveBranchUserPayload(user: SyncUser, actor: Actor, useYn: 'Y' | 'N' = user.active ? 'Y' : 'N'): SaveBranchUserPayload {
  const actorName = actor.fullName || actor.username;
  return {
    userId: user.username,
    userNm: user.fullName || user.username,
    pwd: user.passwordHash,
    adrs: null,
    cntc: user.phone,
    authCd: user.role?.name ?? null,
    remark: null,
    useYn,
    // This system does not keep who first registered an account, so regr* and modr* are both the
    // user making this change (the spec example does the same).
    regrNm: actorName,
    regrId: actor.username,
    modrNm: actorName,
    modrId: actor.username,
  };
}

/** One initialized, active device per branch (the oldest), keyed by branch id. */
async function devicesFor(tx: Tx, branchIds: string[]): Promise<Map<string, string>> {
  if (branchIds.length === 0) return new Map();
  const devices = await tx.device.findMany({
    where: { branchId: { in: branchIds }, active: true, initializedAt: { not: null } },
    select: { id: true, branchId: true },
    orderBy: { createdAt: 'asc' },
  });
  const byBranch = new Map<string, string>();
  for (const device of devices) if (!byBranch.has(device.branchId)) byBranch.set(device.branchId, device.id);
  return byBranch;
}

/**
 * Queues the account for every current branch (useYn from `active`) and every removed branch
 * (useYn "N"). Returns the number of queued messages; 0 means no branch has an initialized device.
 * Clears syncedToRraAt when something was queued (the badge shows "pending" until it is sent).
 */
export async function enqueueUserBackup(
  tx: Tx,
  input: { userId: string; actorId: string; removedBranchIds?: string[] },
): Promise<number> {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { id: true, username: true, fullName: true, phone: true, passwordHash: true, active: true, role: { select: { name: true } }, branches: { select: { branchId: true } } },
  });
  const actor = await tx.user.findUniqueOrThrow({ where: { id: input.actorId }, select: { username: true, fullName: true } });
  const current = user.branches.map((row) => row.branchId);
  const removed = (input.removedBranchIds ?? []).filter((id) => !current.includes(id));
  const devices = await devicesFor(tx, [...current, ...removed]);

  let queued = 0;
  for (const [branchIds, useYn] of [
    [current, user.active ? 'Y' : 'N'],
    [removed, 'N'],
  ] as const) {
    for (const branchId of [...branchIds].sort()) {
      const deviceId = devices.get(branchId);
      if (!deviceId) continue;
      await enqueue(tx, {
        deviceId,
        endpoint: SAVE_BRANCH_USERS_PATH,
        sourceType: USER_SOURCE_TYPE,
        sourceId: user.id,
        payload: toSaveBranchUserPayload(user, actor, useYn),
      });
      queued += 1;
    }
  }
  if (queued > 0) await tx.user.update({ where: { id: user.id }, data: { syncedToRraAt: null } });
  return queued;
}

/**
 * Badge state per user from their outbox rows. A DEAD row only counts while no later message of the
 * user was SENT to the same device (a later message carries the full, current account).
 */
export async function rraSyncStates(
  db: Pick<Tx, 'outbox'>,
  users: { id: string; syncedToRraAt: Date | null }[],
): Promise<Map<string, UserRraSync>> {
  const rows = users.length
    ? await db.outbox.findMany({
        where: { sourceType: USER_SOURCE_TYPE, sourceId: { in: users.map((user) => user.id) } },
        select: { id: true, sourceId: true, deviceId: true, status: true },
        orderBy: { id: 'asc' },
      })
    : [];
  const states = new Map<string, UserRraSync>();
  for (const user of users) {
    const mine = rows.filter((row) => row.sourceId === user.id);
    const lastSent = new Map<string, bigint>();
    for (const row of mine) if (row.status === 'SENT') lastSent.set(row.deviceId, row.id);
    if (mine.some((row) => row.status === 'PENDING' || row.status === 'FAILED')) states.set(user.id, 'PENDING');
    else if (mine.some((row) => row.status === 'DEAD' && row.id > (lastSent.get(row.deviceId) ?? -1n))) states.set(user.id, 'FAILED');
    else states.set(user.id, user.syncedToRraAt ? 'SYNCED' : 'NOT_SYNCED');
  }
  return states;
}
