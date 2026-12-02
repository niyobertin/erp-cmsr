import type { RequestHandler } from 'express';
import { AUDITOR_ROLE_NAME } from '@cmsr/shared';
import { AppError } from '../lib/errors.js';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The Auditor role is read-only everywhere: any non-GET request from it is rejected. Runs after requireAuth. */
export const readOnlyForAuditor: RequestHandler = function readOnlyForAuditor(req, _res, next) {
  if (req.user?.roleName === AUDITOR_ROLE_NAME && !READ_METHODS.has(req.method)) {
    return next(new AppError(403, 'READ_ONLY_ROLE', 'The Auditor role is read-only'));
  }
  next();
};
