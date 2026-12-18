import type { Request, Response } from 'express';
import type { createDeviceSchema, updateDeviceSchema } from '@cmsr/shared';
import type { z } from 'zod';
import { requestRraSync } from '../../lib/jobQueue.js';
import { tenantContext as context } from '../../lib/tenant.js';
import * as service from './device.service.js';

const id = (req: Request) => req.params.id as string;

export async function listForBranch(req: Request, res: Response) {
  res.json({ data: await service.listBranchDevices(id(req), context(req)) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createDevice(id(req), req.body as z.output<typeof createDeviceSchema>, context(req)));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getDevice(id(req), context(req)));
}

export async function initialize(req: Request, res: Response) {
  const device = await service.initializeDevice(id(req), context(req));
  // First RRA codes download through the new device (CMSR-25); runs in the worker, after commit.
  await requestRraSync({ kind: 'codes', deviceId: device.id, reason: 'device-initialized' });
  res.json(device);
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateDevice(id(req), req.body as z.output<typeof updateDeviceSchema>, context(req)));
}
