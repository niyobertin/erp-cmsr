import type { Request, Response } from 'express';
import type { tinResetSchema } from '@cmsr/shared';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import * as service from './serviceMode.service.js';

export async function status(req: Request, res: Response) {
  res.json(await service.getStatus(prisma, { companyId: req.user!.companyId }));
}

export async function tinReset(req: Request, res: Response) {
  const result = await service.resetTin(prisma, req.body as z.output<typeof tinResetSchema>, {
    userId: req.user!.id,
    companyId: req.user!.companyId,
    roleName: req.user!.roleName,
    ip: req.ip,
  });
  res.json(result);
}
