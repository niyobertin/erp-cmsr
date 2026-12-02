import type { Request, Response } from 'express';
import type { createUserSchema, listUsersQuerySchema, updateUserSchema } from '@cmsr/shared';
import type { z } from 'zod';
import { tenantContext as context } from '../../lib/tenant.js';
import * as service from './users.service.js';

const id = (req: Request) => req.params.id as string;

export async function list(req: Request, res: Response) {
  res.json(await service.listUsers(req.query as unknown as z.output<typeof listUsersQuerySchema>, context(req)));
}

export async function options(req: Request, res: Response) {
  res.json(await service.getOptions(context(req)));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getUser(id(req), context(req)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createUser(req.body as z.output<typeof createUserSchema>, context(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateUser(id(req), req.body as z.output<typeof updateUserSchema>, context(req)));
}

export async function resetPassword(req: Request, res: Response) {
  // The temporary password is shown once: never cache this response.
  res.set('Cache-Control', 'no-store').json(await service.resetPassword(id(req), context(req)));
}

export async function setPin(req: Request, res: Response) {
  res.json(await service.setPin(id(req), (req.body as { pin: string | null }).pin, context(req)));
}
