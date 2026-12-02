import type { Request, Response } from 'express';
import {
  type CreateSale,
  type ListTrainingInvoicesQuery,
  type RefundSaleInput,
} from '@cmsr/shared';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import { saleContext } from './sales.controller.js';
import * as sales from './sales.service.js';
import { listTrainingInvoices } from './training.service.js';

export async function create(req: Request, res: Response) {
  const result = await sales.createTrainingSale(
    req.body as CreateSale,
    await saleContext(req),
    req.header('idempotency-key')!.trim(),
  );
  res.status(201).json(result);
}

export async function refund(req: Request, res: Response) {
  const body = req.body as RefundSaleInput;
  const result = await sales.refundTrainingSale(
    req.params.id as string,
    await saleContext(req),
    req.header('idempotency-key')!.trim(),
    body.lines,
    body.refundReasonCd,
    body.justification,
    body.recipientName,
    body.payments,
  );
  res.status(201).json(result);
}

export async function list(req: Request, res: Response) {
  const ctx = tenantContext(req);
  const invoices = await listTrainingInvoices(req.query as unknown as ListTrainingInvoicesQuery, {
    companyId: requireCompany(ctx),
    branchId: req.branchId!,
  });
  res.json(invoices);
}
