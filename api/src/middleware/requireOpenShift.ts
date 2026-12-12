import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import { config } from '../lib/config.js';
import { prisma } from '../lib/prisma.js';

/**
 * Cash shift gate (CMSR-68). While REQUIRE_OPEN_SHIFT is true, a receipt that takes money (NS/NR) is
 * refused with 423 SHIFT_REQUIRED unless an OPEN shift exists on the device. When the flag is off the
 * middleware only attaches the shift, so invoices are still linked to it for reconciliation.
 */
export async function requireOpenShift(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const branchId = req.branchId;
  const deviceId = req.deviceId;
  if (!branchId || !deviceId) return next();

  const shift = await prisma.cashShift.findFirst({
    where: { branchId, deviceId, status: 'OPEN' },
    select: { id: true },
    orderBy: { openedAt: 'desc' },
  });
  if (!shift) {
    if (!config.REQUIRE_OPEN_SHIFT) return next();
    return next(new AppError(423, 'SHIFT_REQUIRED', 'Open a cash shift before issuing a receipt'));
  }
  req.shiftId = shift.id;
  next();
}
