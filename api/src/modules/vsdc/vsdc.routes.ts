import { Router } from 'express';
import { PERMISSIONS } from '@cmsr/shared';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import { prisma } from '../../lib/prisma.js';
import * as vsdcHealth from './vsdcHealth.service.js';

export const healthQuery = z.object({ deviceId: z.string().uuid().optional() });

/** /api/v1/vsdc — VSDC status for the tills and the back office (CMSR-30). */
export const vsdcRouter: Router = Router();

vsdcRouter.get(
  '/health',
  requirePermission(PERMISSIONS.SALES_CREATE, PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW),
  validate({ query: healthQuery }),
  async (req, res) => {
    const user = req.user!;
    const { deviceId: requested } = req.query as z.infer<typeof healthQuery>;
    let deviceId = requested ?? null;
    if (deviceId) {
      const device = await prisma.device.findUnique({ where: { id: deviceId }, select: { branchId: true } });
      if (!device || !user.branchIds.includes(device.branchId)) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
    } else {
      const branchId = req.header('x-branch-id')?.trim() || user.activeBranchId;
      if (!branchId || !user.branchIds.includes(branchId)) throw new AppError(403, 'BRANCH_FORBIDDEN', 'You are not assigned to this branch');
      deviceId = await vsdcHealth.branchDeviceId(branchId);
      if (!deviceId) throw new AppError(404, 'DEVICE_NOT_FOUND', 'This branch has no initialized device');
    }
    res.json(await vsdcHealth.status(deviceId));
  },
);
