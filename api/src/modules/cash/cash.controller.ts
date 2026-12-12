import type { Request, Response } from 'express';
import type { CloseCashShift, CreateCashMovement, ListCashMovementsQuery, ListCashShiftsQuery, OpenCashShift } from '@cmsr/shared';
import { tenantContext } from '../../lib/tenant.js';
import * as cash from './cash.service.js';

function cashContext(req: Request): cash.CashContext {
  return {
    ...tenantContext(req),
    branchId: req.branchId!,
    deviceId: req.deviceId,
  };
}

/** POST /cash/shifts — opens the till session. */
export async function open(req: Request, res: Response) {
  res.status(201).json(await cash.open(req.body as OpenCashShift, cashContext(req)));
}

/** GET /cash/shifts/current — null when no shift is open. */
export async function current(req: Request, res: Response) {
  res.json(await cash.current(cashContext(req)));
}

/** GET /cash/shifts */
export async function list(req: Request, res: Response) {
  res.json(await cash.list(req.query as unknown as ListCashShiftsQuery, cashContext(req)));
}

/** GET /cash/shifts/:id */
export async function get(req: Request, res: Response) {
  res.json(await cash.get(req.params.id as string, cashContext(req)));
}

/** POST /cash/shifts/:id/close — computes expected cash and the variance server-side. */
export async function close(req: Request, res: Response) {
  res.json(await cash.close(req.params.id as string, req.body as CloseCashShift, cashContext(req)));
}

/** GET /cash/movements */
export async function listMovements(req: Request, res: Response) {
  res.json(await cash.listMovements(req.query as unknown as ListCashMovementsQuery, cashContext(req)));
}

/** POST /cash/movements — deposit (IN) or withdrawal (OUT). */
export async function createMovement(req: Request, res: Response) {
  res.status(201).json(await cash.createMovement(req.body as CreateCashMovement, cashContext(req)));
}
