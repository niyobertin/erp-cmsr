import type { Request, Response } from 'express';
import type { CreatePrinter, ListPrintersQuery, SetPrinterActiveInput, UpdatePrinterInput } from '@cmsr/shared';
import { config } from '../../lib/config.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as service from './printers.service.js';

const id = (req: Request) => req.params.id as string;
const printerContext = (req: Request) => {
  const ctx = tenantContext(req);
  return { ...ctx, companyId: requireCompany(ctx), branchId: req.branchId! };
};

export async function list(req: Request, res: Response) {
  res.json({ data: await service.listPrinters(printerContext(req), req.query as unknown as ListPrintersQuery) });
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createPrinter(req.body as CreatePrinter, printerContext(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updatePrinter(id(req), req.body as UpdatePrinterInput, printerContext(req)));
}

export async function setActive(req: Request, res: Response) {
  res.json(await service.setPrinterActive(id(req), req.body as SetPrinterActiveInput, printerContext(req)));
}

export async function test(req: Request, res: Response) {
  res.json(await service.testPrinter(id(req), printerContext(req), config.PRINT_TIMEOUT_MS));
}
