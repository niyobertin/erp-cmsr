import type { Request, Response } from 'express';
import type { CreateCategory, ListCategoriesQuery, UpdateCategory } from '@cmsr/shared';
import { tenantContext as context } from '../../lib/tenant.js';
import * as service from './categories.service.js';

const id = (req: Request) => req.params.id as string;

export async function list(req: Request, res: Response) {
  res.json({ data: await service.tree(req.query as unknown as ListCategoriesQuery, context(req)) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.create(req.body as CreateCategory, context(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.update(id(req), req.body as UpdateCategory, context(req)));
}

export async function setActive(req: Request, res: Response) {
  res.json(await service.setActive(id(req), (req.body as { active: boolean }).active, context(req)));
}
