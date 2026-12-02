import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import * as vsdcHealth from '../modules/vsdc/vsdcHealth.service.js';

/**
 * 423 VSDC_BLOCKED while the branch device's VSDC status is BLOCKED (RRA #16, #22, test T11): no receipt
 * of any type (NS/NR/CS/CR/TS/TR/PS) may be issued. Attach after requireInitializedDevice (which sets
 * req.deviceId) on every receipt-issuing route.
 */
export async function requireVsdcAvailable(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (!req.deviceId) return next(new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Device not initialized — complete the first-run wizard'));
  const health = await vsdcHealth.status(req.deviceId);
  if (health.status === 'BLOCKED') {
    return next(
      new AppError(423, 'VSDC_BLOCKED', 'The VSDC is not reachable. Receipts cannot be issued until it is back.', {
        lastOkAt: health.lastOkAt,
        failures: health.failures,
      }),
    );
  }
  next();
}
