import type { Request, Response } from 'express';
import {
  type ConvertProformaInput,
  type ConvertProformaQuery,
  type CreateProforma,
  type EmailProformaInput,
  type ListProformasQuery,
} from '@cmsr/shared';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as proformas from './proforma.service.js';
import { saleContext } from './sales.controller.js';

function readContext(req: Request) {
  const ctx = tenantContext(req);
  return {
    companyId: requireCompany(ctx),
    branchId: req.branchId!,
  };
}

export async function create(req: Request, res: Response) {
  const created = await proformas.createProforma(
    req.body as CreateProforma,
    await saleContext(req),
    req.header('idempotency-key')!.trim(),
  );
  res.status(201).json(created);
}

export async function list(req: Request, res: Response) {
  res.json(
    await proformas.listProformas(req.query as unknown as ListProformasQuery, readContext(req)),
  );
}

export async function get(req: Request, res: Response) {
  res.json(await proformas.getProforma(req.params.id as string, readContext(req)));
}

export async function pdf(req: Request, res: Response) {
  const { buffer, invoiceNo } = await proformas.proformaPdf(
    req.params.id as string,
    readContext(req),
  );
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="proforma-${invoiceNo}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buffer);
}

export async function email(req: Request, res: Response) {
  const body = req.body as EmailProformaInput;
  await proformas.emailProforma(req.params.id as string, body.to, readContext(req));
  res.json({ sent: true });
}

export async function convert(req: Request, res: Response) {
  const query = req.query as unknown as ConvertProformaQuery;
  const created = await proformas.convertProforma(
    req.params.id as string,
    req.body as ConvertProformaInput,
    query.confirmPriceChanges,
    await saleContext(req),
    req.header('idempotency-key')!.trim(),
  );
  res.status(201).json(created);
}
