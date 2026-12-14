import type { Request, Response } from 'express';
import {
  PERMISSIONS,
  type InvoiceSalesOrderInput,
  type ListSalesOrdersQuery,
  type SalesOrder,
} from '@cmsr/shared';
import { getRolePermissions } from '../../lib/permissionCache.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import { saleContext } from '../sales/sales.controller.js';
import * as service from './salesOrders.service.js';

const id = (req: Request) => req.params.id as string;

function orderContext(req: Request): service.OrderContext {
  const ctx = tenantContext(req);
  return { userId: ctx.userId, companyId: requireCompany(ctx), branchId: req.branchId!, ip: ctx.ip };
}

async function canOverridePrice(req: Request): Promise<boolean> {
  const held = req.user!.roleId ? await getRolePermissions(req.user!.roleId) : new Set<string>();
  return held.has(PERMISSIONS.SALES_DISCOUNT_OVERRIDE);
}

export async function list(req: Request, res: Response) {
  res.json(await service.listOrders(req.query as unknown as ListSalesOrdersQuery, orderContext(req)));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getOrder(id(req), orderContext(req)));
}

export async function create(req: Request, res: Response) {
  res.status(201).json(await service.createOrder(req.body as SalesOrder, orderContext(req), await canOverridePrice(req)));
}

export async function update(req: Request, res: Response) {
  res.json(await service.updateOrder(id(req), req.body as SalesOrder, orderContext(req), await canOverridePrice(req)));
}

export async function confirm(req: Request, res: Response) {
  res.json(await service.confirmOrder(id(req), orderContext(req)));
}

export async function cancel(req: Request, res: Response) {
  res.json(await service.cancelOrder(id(req), orderContext(req)));
}

export async function invoice(req: Request, res: Response) {
  const result = await service.invoiceOrder(
    id(req),
    req.body as InvoiceSalesOrderInput,
    await saleContext(req),
    req.header('idempotency-key')!.trim(),
  );
  res.status(201).json(result);
}
