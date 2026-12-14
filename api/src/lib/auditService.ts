import { Prisma } from '@prisma/client';
// Allowed audit actions per the RRA compliance spec
export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'CANCEL'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'SETTING_CHANGE'
  | 'EXPORT'
  | 'TIN_RESET';

/**
 * Record an audit log entry inside the given Prisma transaction.
 * The service passes `tx` from `prisma.$transaction()`, so the audit row
 * is committed atomically with the business change.
 *
 * @param tx           Prisma transaction client
 * @param params       — userId (string | undefined), action, entity, entityId,
 *                     before (Json | undefined), after (Json | undefined),
 *                     reason (String | undefined), ip (String | undefined)
 * @returns            the created AuditLog row
 */
export async function record(tx: Prisma.TransactionClient, params: {
  userId: string | undefined;
  action: AuditAction;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  ip?: string;
}) {
  // Mask secrets from before/after payloads before storing in the journal.
  // This recursive function removes keys that could contain sensitive data:
  // passwords, PINs, tokens, keys, secrets, and RRA-specific fields (sdcId, mrcNo, custTin).
  const maskSecrets = (obj: unknown): unknown => {
    if (obj === null || obj === undefined) return obj;
    if (Array.isArray(obj)) return obj.map(maskSecrets);
    if (typeof obj !== 'object') return obj;

    const o: Record<string, unknown> = obj as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(o)) {
      const lower = key.toLowerCase();
      if (
        lower.includes('password') ||
        lower.includes('pin') ||
        lower.includes('token') ||
        lower.includes('key') ||
        lower.includes('secret') ||
        lower === 'sdcid' ||
        lower === 'mrcno' ||
        lower === 'custtin'
      ) {
        result[key] = '****MASKED****';
      } else {
        result[key] = maskSecrets(value);
      }
    }
    return result;
  };

  const safeBefore = params.before
    ? (maskSecrets(params.before as Record<string, unknown>) as Prisma.InputJsonValue)
    : undefined as Prisma.InputJsonValue | undefined;
  const safeAfter = params.after
    ? (maskSecrets(params.after as Record<string, unknown>) as Prisma.InputJsonValue)
    : undefined as Prisma.InputJsonValue | undefined;

  return tx.auditLog.create({
    data: {
      userId: params.userId,
      action: params.action,
      entity: params.entity,
      entityId: params.entityId,
      before: safeBefore,
      after: safeAfter,
      reason: params.reason,
      ip: params.ip,
    },
  });
}

/**
 * Convenience: create audit context from an Express request.
 * The `audit` middleware attaches `req.auditContext` which this service
 * expects to find: { userId, ip, reason }.
 *
 * Example usage in a service:
 *   const { userId, ip, reason } = req.auditContext ?? {};
 *   await auditService.record(tx, {
 *     userId,
 *     action: 'CREATE',
 *     entity: 'SalesInvoice',
 *     entityId: newInvcId,
 *     before,
 *     after: { ... },
 *     reason,
 *     ip,
 *   });
 */
export type AuditContext = {
  userId: string | undefined;
  ip: string | undefined;
  reason: string | undefined;
};

/**
 * Extract audit context from Express request, set by the `audit` middleware.
 * Returns { userId, ip, reason } — all optional, but reason is required
 * for SETTING_CHANGE actions (enforced by the service or controller layer).
 */
export function getAuditContext(req: Record<string, unknown>): AuditContext {
  // The Express middleware sets req.auditContext
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ctx = (req as any).auditContext ?? {};
  return {
    userId: ctx?.userId,
    ip: ctx?.ip,
    reason: ctx?.reason,
  };
}

/**
 * Validate that required fields are present for the given action.
 * Currently: reason is required for SETTING_CHANGE.
 * Throw Error if validation fails (the caller can wrap in AppError).
 */
export function validateAction(action: AuditAction, reason?: string | undefined): void {
  if (action === 'SETTING_CHANGE' && !reason) {
    throw new Error('AUDIT_REASON_REQUIRED: "reason" is required for SETTING_CHANGE audit actions');
  }
}