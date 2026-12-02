import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { validateAction, type AuditAction } from '../lib/auditService.js';

/**
 * Express middleware that attaches `req.auditContext` for use by services.
 *
 * Usage in routes:
 *   router.post(
 *     '/',
 *     requirePermission('sales.create'),
 *     validate({ body: createSaleSchema }),
 *     idempotency(),
 *     audit('CREATE', 'SalesInvoice'),           // ← attaches auditContext
 *     controller.create                                                        // service receives tx + uses auditService.record()
 *   );
 *
 * The `action` and `entity` strings are passed through so the middleware
 * can log them; the actual recording is done by the service via
 * `auditService.record(tx, ...)` using `req.auditContext`.
 *
 * For SETTING_CHANGE actions, the `reason` query/header/body parameter
 * must be provided by the caller via `req.auditContext.reason` — the
 * service must pass it to `auditService.record()`.
 *
 * @param action - one of CREATE, UPDATE, CANCEL, LOGIN, LOGIN_FAILED, SETTING_CHANGE, EXPORT
 * @param entity - the affected entity e.g. "SalesInvoice", "AppSetting", "User"
 */
export function audit(action: AuditAction, entity: string): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    // Extract userId from JWT (already attached by requireAuth middleware)
    // or from session; fall back to undefined for unauthenticated actions
    // (e.g. VSDC-initiated backup/restore).
    const userId = req.user?.id ?? undefined;

    // Try to get reason from various sources:
    // 1. req.auditContext (if set by a previous audit call — unlikely but possible)
    // 2. Body, query, or params — the callee should have already populated auditContext
    //    but we provide a fallback by reading the most likely field names.
    let reason: string | undefined = req.auditContext?.reason;

    if (!reason) {
      // Check common reason fields across the codebase
      // Use explicit casts since Express request types don't align perfectly with Record<string, unknown>
      const body = req.body;
      const query = req.query;
      const params = req.params;
      reason =
        ((body as Record<string, unknown>)?.reason as string | undefined) ||
        ((query as Record<string, unknown>)?.reason as string | undefined) ||
        ((params as Record<string, unknown>)?.reason as string | undefined);
    }

    // Validate: reason is required for SETTING_CHANGE
    validateAction(action, reason);

    // Attach audit context for the service layer
    req.auditContext = {
      userId,
      entity,
      ip: req.ip,
      reason,
    };

    next();
  };
}

/**
 * Shorthand for when you need the reason from the request body/query
 * but want the middleware to auto-extract it. Use like:
 *
 *   router.post(
 *     '/settings',
 *     requirePermission('settings.update'),
 *     validate({ body: updateSettingSchema }),
 *     audit('UPDATE', 'AppSetting'),     // reason will be read from req.body.reason
 *     controller.update
 *   );
 *
 * The service should then do:
 *   const { reason, entity } = req.auditContext;
 *   await auditService.record(tx, { userId, action, entity, entityId, before, after, reason, ip });
 */