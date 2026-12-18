import type { Request, Response } from 'express';
import type { createBranchSchema, createCompanySchema, updateBranchSchema, updateCompanyWithTinSchema } from '@cmsr/shared';
import type { z } from 'zod';
import { tenantContext as context } from '../../lib/tenant.js';
import * as service from './organisation.service.js';

const id = (req: Request) => req.params.id as string;

export async function listCompanies(req: Request, res: Response) {
  res.json({ data: await service.listCompanies(context(req)) });
}

export async function getCompany(req: Request, res: Response) {
  res.json(await service.getCompany(id(req), context(req)));
}

export async function createCompany(req: Request, res: Response) {
  res.status(201).json(await service.createCompany(req.body as z.output<typeof createCompanySchema>, context(req)));
}

export async function updateCompany(req: Request, res: Response) {
  res.json(await service.updateCompany(id(req), req.body as z.output<typeof updateCompanyWithTinSchema>, context(req)));
}

export async function listBranches(req: Request, res: Response) {
  res.json({ data: await service.listBranches(id(req), context(req)) });
}

export async function createBranch(req: Request, res: Response) {
  res.status(201).json(await service.createBranch(id(req), req.body as z.output<typeof createBranchSchema>, context(req)));
}

export async function updateBranch(req: Request, res: Response) {
  res.json(await service.updateBranch(id(req), req.body as z.output<typeof updateBranchSchema>, context(req)));
}

export async function deleteCompany(req: Request, res: Response) {
  await service.deleteCompany(id(req), context(req));
  res.status(204).end();
}
