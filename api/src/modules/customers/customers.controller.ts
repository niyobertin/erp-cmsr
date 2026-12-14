import type { Request, Response } from 'express';
import type { CreateCustomer, ListCustomersQuery, StatementQuery, UpdateCustomer } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as service from './customers.service.js';
import { getCustomerCredit, getStatement } from './statement.service.js';
import { renderStatementPdf } from './statementPdf.js';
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

/** GET /customers/:id/credit: limit, outstanding and available credit (CMSR-40). */
export async function credit(req: Request, res: Response) {
  res.json(await getCustomerCredit(id(req), { companyId: requireCompany(tenantContext(req)) }));
}

/** GET /customers/:id/statement: credit invoices, refunds and the running balance (CMSR-40). */
export async function statement(req: Request, res: Response) {
  res.json(await getStatement(id(req), req.query as unknown as StatementQuery, { companyId: requireCompany(tenantContext(req)) }));
}

/** GET /customers/:id/statement.pdf: the same statement as an A4 PDF. */
export async function statementPdf(req: Request, res: Response) {
  const data = await getStatement(id(req), req.query as unknown as StatementQuery, { companyId: requireCompany(tenantContext(req)) });
  const pdf = await renderStatementPdf(data);
  // Exporting a customer's statement is audited (who took the data out, and for which period).
  await auditService.record(prisma, {
    userId: req.user!.id,
    action: 'EXPORT',
    entity: 'Customer',
    entityId: data.customer.id,
    after: { document: 'statement.pdf', from: data.from, to: data.to },
    ip: req.ip,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="statement-${data.customer.custNo}-${data.to}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}
