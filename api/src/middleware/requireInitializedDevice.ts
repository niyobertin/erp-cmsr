import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

/**
 * Returns 423 DEVICE_NOT_INITIALIZED unless the current branch has an active device that completed
 * VSDC initialization (CMSR-29). On success sets req.deviceId for the controller.
 * Attach after requireAuth, requirePermission and branchScope on sales routes.
 */
export async function requireInitializedDevice(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const branchId = req.branchId ?? req.user?.activeBranchId;
  if (!branchId) return next(new AppError(403, 'BRANCH_REQUIRED', 'No branch selected or assigned'));

  const device = await prisma.device.findFirst({
    where: { branchId, active: true, initializedAt: { not: null } },
    select: { id: true },
    orderBy: { initializedAt: 'asc' },
  });
  if (!device) {
    return next(new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Device not initialized — complete the first-run wizard'));
  }
  req.deviceId = device.id;
  next();
}
