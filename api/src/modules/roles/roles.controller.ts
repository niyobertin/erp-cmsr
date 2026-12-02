import type { Request, Response } from 'express';
import type { CreateRoleInput, UpdateRoleInput } from '@cmsr/shared';
import { tenantContext as context } from '../../lib/tenant.js';
import * as service from './roles.service.js';

export async function list(req: Request, res: Response) {
  res.json({ data: await service.listRoles(context(req)) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createRole(req.body as CreateRoleInput, context(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateRole(req.params.id as string, req.body as UpdateRoleInput, context(req)));
}

export function listPermissions(_req: Request, res: Response) {
  res.json({ data: service.listPermissions() });
}
