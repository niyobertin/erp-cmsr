import type { Request, Response } from 'express';
import type { CreateSupplier, ListSuppliersQuery, UpdateSupplier, UpsertSupplierItemMap } from '@cmsr/shared';
import { tenantContext as context } from '../../lib/tenant.js';
import * as service from './suppliers.service.js';

const id = (req: Request) => req.params.id as string;

export async function list(req: Request, res: Response) {
  res.json(await service.listSuppliers(req.query as unknown as ListSuppliersQuery, context(req)));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getSupplier(id(req), context(req)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createSupplier(req.body as CreateSupplier, context(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateSupplier(id(req), req.body as UpdateSupplier, context(req)));
}

export async function setActive(req: Request, res: Response) {
  res.json(await service.setSupplierActive(id(req), (req.body as { active: boolean }).active, context(req)));
}

export async function listItemMaps(req: Request, res: Response) {
  res.json(await service.listItemMaps(id(req), context(req)));
}

export async function upsertItemMap(req: Request, res: Response) {
  res.json(await service.upsertItemMap(id(req), req.body as UpsertSupplierItemMap, context(req)));
}

export async function deleteItemMap(req: Request, res: Response) {
  await service.deleteItemMap(id(req), req.params.supplierItemCd as string, context(req));
  res.status(204).end();
}
