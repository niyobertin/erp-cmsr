import type { Request, Response } from 'express';
import type { CreateCustomer, ListCustomersQuery, UpdateCustomer } from '@cmsr/shared';
import { tenantContext } from '../../lib/tenant.js';
import * as service from './customers.service.js';
import { lookupTaxpayer, type TaxpayerContext } from './taxpayers.service.js';

const id = (req: Request) => req.params.id as string;

/** Tenant context plus the active branch (x-branch-id when assigned, else the token's), for the VSDC device. */
function context(req: Request): TaxpayerContext {
  const requested = req.header('x-branch-id')?.trim();
  const branchIds = req.user!.branchIds;
  const branchId = requested && branchIds.includes(requested) ? requested : req.user!.activeBranchId || undefined;
  return { ...tenantContext(req), branchId };
}

export async function list(req: Request, res: Response) {
  res.json(await service.listCustomers(req.query as unknown as ListCustomersQuery, context(req)));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getCustomer(id(req), context(req)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createCustomer(req.body as CreateCustomer, context(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateCustomer(id(req), req.body as UpdateCustomer, context(req)));
}

export async function setActive(req: Request, res: Response) {
  res.json(await service.setCustomerActive(id(req), (req.body as { active: boolean }).active, context(req)));
}

export async function taxpayer(req: Request, res: Response) {
  res.set('Cache-Control', 'no-store').json(await lookupTaxpayer(req.params.tin as string, context(req)));
}
