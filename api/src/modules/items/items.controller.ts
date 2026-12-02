import type { Request, Response } from 'express';
import type { CreateItem, ItemLookupQuery, ListItemsQuery, ReplaceComponents, UpdateItem } from '@cmsr/shared';
import { tenantContext as context } from '../../lib/tenant.js';
import * as bom from './bom.service.js';
import * as restore from './items.restore.js';
import * as service from './items.service.js';

const id = (req: Request) => req.params.id as string;

export async function list(req: Request, res: Response) {
  res.json(await service.listItems(req.query as unknown as ListItemsQuery, context(req)));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getItem(id(req), context(req)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createItem(req.body as CreateItem, context(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateItem(id(req), req.body as UpdateItem, context(req)));
}

export async function setActive(req: Request, res: Response) {
  res.json(
    await service.setItemActive(id(req), (req.body as { active: boolean }).active, context(req)),
  );
}

export async function stock(req: Request, res: Response) {
  res.json(await service.getItemStock(id(req), { ...context(req), branchIds: req.user!.branchIds }));
}

export async function resync(req: Request, res: Response) {
  res.json(await service.resyncItem(id(req), context(req)));
}

export async function resyncFailed(req: Request, res: Response) {
  res.json(await service.resyncFailedItems(context(req)));
}

/** The device to restore through: x-branch-id if the user is assigned to it, else the active branch. */
export async function restoreFromRra(req: Request, res: Response) {
  const requested = req.header('x-branch-id')?.trim();
  const branchIds = req.user!.branchIds;
  const branchId =
    requested && branchIds.includes(requested) ? requested : req.user!.activeBranchId || undefined;
  res.json(await restore.restoreFromRra({ ...context(req), branchId }));
}

export async function lookup(req: Request, res: Response) {
  res.json(
    await service.lookupByBarcode(req.query as unknown as ItemLookupQuery, { ...context(req), branchId: req.branchId! }),
  );
}

/** GET /items/:id/components and GET /items/:id/bom-cost return the same BOM with its unit cost. */
export async function components(req: Request, res: Response) {
  res.json(await bom.listComponents(id(req), context(req)));
}

export async function replaceComponents(req: Request, res: Response) {
  res.json(await bom.replaceComponents(id(req), req.body as ReplaceComponents, context(req)));
}
