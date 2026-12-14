import type { Request, Response } from 'express';
import type { CreateSupplier, ListSuppliersQuery, StatementDto, StatementQuery, UpdateSupplier, UpsertSupplierItemMap } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany } from '../../lib/tenant.js';
import { renderStatementPdf } from '../customers/statementPdf.js';
import { getSupplierBalance, getSupplierStatement } from './statement.service.js';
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

/** The caller's company and branches: a supplier statement only covers documents of the user's branches (CMSR-42). */
const apContext = (req: Request) => ({ companyId: requireCompany(context(req)), branchIds: req.user!.branchIds });

/** GET /suppliers/:id/balance: what we owe the supplier (Σ open balances − advances), the figure the AP ageing uses. */
export async function balance(req: Request, res: Response) {
  res.json(await getSupplierBalance(id(req), apContext(req)));
}

/** GET /suppliers/:id/statement: purchases, returns, payments and the balance due. */
export async function statement(req: Request, res: Response) {
  res.json(await getSupplierStatement(id(req), req.query as unknown as StatementQuery, apContext(req)));
}

/** GET /suppliers/:id/statement.pdf: the same statement as an A4 PDF. */
export async function statementPdf(req: Request, res: Response) {
  const data = await getSupplierStatement(id(req), req.query as unknown as StatementQuery, apContext(req));
  // The PDF layout is shared with the customer statement: purchased = increases what we owe, reduced = returns and payments.
  const asStatement: StatementDto = {
    customer: { id: data.supplier.id, custNo: '', name: data.supplier.name, tin: data.supplier.tin, paymentTermDays: data.supplier.paymentTermDays, creditLimit: '0.00' },
    company: data.company,
    from: data.from,
    to: data.to,
    openingBalance: data.openingBalance,
    lines: data.lines.map((line) => ({
      date: line.date,
      kind: line.kind === 'PURCHASE' ? 'INVOICE' : line.kind === 'RETURN' ? 'REFUND' : 'PAYMENT',
      reference: line.reference,
      invoiceId: line.documentId,
      description: line.description,
      debit: line.purchased,
      credit: line.reduced,
      balance: line.balance,
    })),
    totalDebit: data.totalPurchased,
    totalCredit: data.totalReduced,
    closingBalance: data.closingBalance,
  };
  const pdf = await renderStatementPdf(asStatement, {
    title: 'SUPPLIER STATEMENT',
    partyLine: [data.supplier.tin ? `TIN ${data.supplier.tin}` : null, `Payment terms ${data.supplier.paymentTermDays} day${data.supplier.paymentTermDays === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
    increaseLabel: 'Purchased',
    reductionLabel: 'Returns/paid',
    closingLabel: 'Balance due to supplier (RWF)',
    note: 'Purchased = credit part of approved purchases. Returns/paid = returns of those purchases and payments made. A negative balance is an advance paid to the supplier.',
  });
  await auditService.record(prisma, {
    userId: req.user!.id,
    action: 'EXPORT',
    entity: 'Supplier',
    entityId: data.supplier.id,
    after: { document: 'statement.pdf', from: data.from, to: data.to },
    ip: req.ip,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="supplier-statement-${data.to}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}
