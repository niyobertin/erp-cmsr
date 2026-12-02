import type { NextFunction, Request, Response } from 'express';
import { findUserForRequest, verifyAccessToken } from '../lib/authService.js';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

/**
 * Rejects the request unless it carries a valid access token for an active user.
 * Role and branches are read from the database on every request, so a role or branch change
 * takes effect immediately rather than when the token expires.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Missing authorization header'));
  }

  const payload = verifyAccessToken(header.slice('Bearer '.length));
  if (!payload) {
    return next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token'));
  }

  // A DB failure propagates to errorHandler (500); it never lets the request through.
  const user = await findUserForRequest(payload.sub);
  if (!user || !user.active) {
    return next(new AppError(401, 'INVALID_TOKEN', 'User not found or inactive'));
  }

  // Only branches of the user's own company count: an assignment to another company's branch (or to a
  // branch that does not exist) never grants access. A user with no company has no working branch.
  const assigned = user.branches.map((row) => row.branchId);
  const owned =
    user.companyId && assigned.length > 0
      ? await prisma.branch.findMany({ where: { id: { in: assigned }, companyId: user.companyId }, select: { id: true } })
      : [];
  const ownedIds = new Set(owned.map((row) => row.id));
  const branchIds = assigned.filter((id) => ownedIds.has(id));
  req.user = {
    id: user.id,
    username: user.username,
    roleId: user.roleId,
    roleName: user.role?.name ?? null,
    companyId: user.companyId,
    branchIds,
    activeBranchId: branchIds.includes(payload.activeBranchId) ? payload.activeBranchId : (branchIds[0] ?? ''),
  };
  next();
}
