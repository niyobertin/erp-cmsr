import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  OVERRIDE_TOKEN_TTL_MINUTES,
  PERMISSIONS,
  type OverrideRequest,
  type OverrideTokenDto,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { registerFailedLogin, verifyPassword } from '../../lib/authService.js';
import { AppError } from '../../lib/errors.js';
import { getRolePermissions } from '../../lib/permissionCache.js';
import { prisma } from '../../lib/prisma.js';

/**
 * Manager override for a credit sale above the customer's credit limit (CMSR-40).
 *
 * The manager types their username and POS PIN at the till; this answers with a token that is
 *  - short-lived (OVERRIDE_TOKEN_TTL_MINUTES),
 *  - single-use (consumed by the sale that needs it; released again if that sale is not signed),
 *  - tied to the company, and to one customer when the till names one,
 *  - stored only as a SHA-256 hash.
 * Every issue and every use is audited with the reason.
 */
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export type OverrideRequester = { userId: string; companyId: string; ip?: string };

export async function issueOverride(input: OverrideRequest, requester: OverrideRequester): Promise<OverrideTokenDto> {
  // The same answer for an unknown manager, an inactive one, one without a PIN and a wrong PIN: nothing to enumerate.
  const denied = () => new AppError(401, 'MANAGER_CREDENTIALS_INVALID', 'Invalid manager username or PIN');
  const manager = await prisma.user.findFirst({
    where: { username: input.managerUsername, companyId: requester.companyId, active: true },
  });
  if (!manager?.posPinHash) throw denied();
  if (manager.lockedUntil && manager.lockedUntil > new Date()) {
    throw new AppError(423, 'ACCOUNT_LOCKED', 'This manager account is locked, try again later');
  }
  if (!(await verifyPassword(input.pin, manager.posPinHash))) {
    const { locked } = await registerFailedLogin(manager.id);
    await auditService.record(prisma, {
      userId: requester.userId,
      action: 'LOGIN_FAILED',
      entity: 'User',
      entityId: manager.id,
      reason: locked ? 'OVERRIDE_PIN_INVALID_LOCKED' : 'OVERRIDE_PIN_INVALID',
      ip: requester.ip,
    });
    throw denied();
  }
  const held = await getRolePermissions(manager.roleId);
  if (!held.has(PERMISSIONS.SALES_DISCOUNT_OVERRIDE)) {
    throw new AppError(403, 'MANAGER_NOT_ALLOWED', 'This user is not allowed to override credit limits');
  }
  if (input.customerId) {
    const customer = await prisma.customer.findFirst({
      where: { id: input.customerId, companyId: requester.companyId },
      select: { id: true },
    });
    if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  }

  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + OVERRIDE_TOKEN_TTL_MINUTES * 60_000);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: manager.id }, data: { failedLogins: 0 } });
    const row = await tx.salesOverride.create({
      data: {
        companyId: requester.companyId,
        customerId: input.customerId ?? null,
        tokenHash: hash(token),
        managerId: manager.id,
        requestedById: requester.userId,
        reason: input.reason,
        expiresAt,
      },
    });
    await auditService.record(tx, {
      userId: requester.userId,
      action: 'CREATE',
      entity: 'SalesOverride',
      entityId: row.id,
      after: { purpose: row.purpose, managerId: manager.id, customerId: row.customerId, expiresAt: expiresAt.toISOString() },
      reason: input.reason,
      ip: requester.ip,
    });
  });
  return { overrideToken: token, expiresAt: expiresAt.toISOString(), managerName: manager.fullName || manager.username };
}

/**
 * Consumes a token inside the sale's first transaction. The UPDATE ... RETURNING is atomic, so two sales racing
 * with the same token cannot both win. Returns the override id (to link it to the invoice), or throws 403.
 */
export async function consumeOverride(
  tx: Prisma.TransactionClient,
  token: string,
  scope: { companyId: string; customerId: string },
): Promise<string> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    UPDATE "SalesOverride" SET "usedAt" = now()
    WHERE "tokenHash" = ${hash(token)}
      AND "companyId" = ${scope.companyId}::uuid
      AND "usedAt" IS NULL
      AND "expiresAt" > now()
      AND ("customerId" IS NULL OR "customerId" = ${scope.customerId}::uuid)
    RETURNING "id"`;
  const row = rows[0];
  if (!row) {
    throw new AppError(
      403,
      'OVERRIDE_INVALID',
      'The manager override has expired, was already used, or is for another customer. Ask the manager again.',
    );
  }
  return row.id;
}

/** After the invoice exists: link the override to it and audit the use. */
export async function linkOverrideToInvoice(
  tx: Prisma.TransactionClient,
  overrideId: string,
  invoiceId: string,
  ctx: { userId: string; ip?: string },
  detail: { limit: string; outstanding: string; creditAmount: string },
): Promise<void> {
  await tx.salesOverride.update({ where: { id: overrideId }, data: { usedInvoiceId: invoiceId } });
  const row = await tx.salesOverride.findUniqueOrThrow({ where: { id: overrideId } });
  await auditService.record(tx, {
    userId: ctx.userId,
    action: 'UPDATE',
    entity: 'SalesOverride',
    entityId: overrideId,
    after: { usedInvoiceId: invoiceId, ...detail },
    reason: row.reason,
    ip: ctx.ip,
  });
}

/** The invoice was not signed (FAILED): the manager's permission was not used, so the token works again until it expires. */
export async function releaseOverrideOfInvoice(tx: Prisma.TransactionClient, invoiceId: string): Promise<void> {
  const released = await tx.salesOverride.findMany({ where: { usedInvoiceId: invoiceId }, select: { id: true } });
  if (released.length === 0) return;
  await tx.salesOverride.updateMany({ where: { usedInvoiceId: invoiceId }, data: { usedAt: null, usedInvoiceId: null } });
  for (const row of released) {
    await auditService.record(tx, {
      userId: undefined,
      action: 'UPDATE',
      entity: 'SalesOverride',
      entityId: row.id,
      after: { released: true, invoiceId },
      reason: 'The credit invoice was not signed, so the override can be used again',
    });
  }
}
