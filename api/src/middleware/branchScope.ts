import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sets req.branchId from the x-branch-id header (or the token's active branch) after checking the user
 * is assigned to that branch (UserBranch, loaded fresh by requireAuth). Services must filter every
 * query by req.branchId. Must run after requireAuth.
 */
export const branchScope: RequestHandler = function branchScope(req, _res, next) {
  if (!req.user) return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));

  const requested = req.header('x-branch-id')?.trim() || req.user.activeBranchId;
  if (!requested) return next(new AppError(403, 'BRANCH_REQUIRED', 'No branch selected or assigned'));
  if (!UUID.test(requested)) return next(new AppError(400, 'BRANCH_INVALID', 'x-branch-id must be a UUID'));
  if (!req.user.branchIds.includes(requested)) {
    return next(new AppError(403, 'BRANCH_FORBIDDEN', 'You are not assigned to this branch'));
  }

  req.branchId = requested;
  next();
};
