import type { RequestHandler } from 'express';
import { PERMISSION_CODES, type PermissionCode } from '@cmsr/shared';
import { AppError } from '../lib/errors.js';
import { getRolePermissions } from '../lib/permissionCache.js';

/** Marks the handlers created here so the route-coverage test can find them in the router stack. */
export const PERMISSION_GUARD = Symbol.for('cmsr.requirePermission');

type PermissionGuard = RequestHandler & { [PERMISSION_GUARD]: readonly PermissionCode[] };

/**
 * Allows the request when the signed-in user's role holds ANY of the given codes; otherwise 403 FORBIDDEN.
 * Must run after requireAuth. For read (GET) routes, also list PERMISSIONS.AUDIT_VIEW so auditors can read.
 */
export function requirePermission(...codes: [PermissionCode, ...PermissionCode[]]): RequestHandler {
  const unknown = codes.filter((code) => !PERMISSION_CODES.includes(code));
  if (codes.length === 0 || unknown.length > 0) {
    throw new Error(`requirePermission needs known permission codes; got: ${codes.join(', ') || '(none)'}`);
  }

  const guard = async function requirePermission(req, _res, next) {
    if (!req.user) return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    const held = await getRolePermissions(req.user.roleId);
    if (codes.some((code) => held.has(code))) return next();
    next(new AppError(403, 'FORBIDDEN', 'You do not have permission to do this', { required: codes }));
  } as PermissionGuard;
  guard[PERMISSION_GUARD] = codes;
  return guard;
}

export function isPermissionGuard(handler: unknown): handler is PermissionGuard {
  return typeof handler === 'function' && PERMISSION_GUARD in handler;
}
