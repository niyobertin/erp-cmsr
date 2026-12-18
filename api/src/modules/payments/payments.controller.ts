import type { Request, Response } from 'express';
import type { BankAccountInput, CreatePayment, ListPaymentsQuery, OpenDocumentsQuery } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { getRolePermissions } from '../../lib/permissionCache.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import * as accounts from './bankAccounts.service.js';
import { renderPaymentReceiptPdf } from './paymentReceiptPdf.js';
import * as service from './payments.service.js';

const id = (req: Request) => req.params.id as string;
const companyOf = (req: Request) => requireCompany(tenantContext(req));
const actor = (req: Request) => ({ userId: req.user!.id, companyId: companyOf(req), ip: req.ip });

export async function create(req: Request, res: Response) {
  const held = req.user!.roleId ? await getRolePermissions(req.user!.roleId) : new Set<string>();
  const payment = await service.createPayment(
    req.body as CreatePayment,
    { userId: req.user!.id, companyId: companyOf(req), branchId: req.branchId!, held, ip: req.ip },
    req.header('idempotency-key')!.trim(),
  );
  res.status(201).json(payment);
}

export async function list(req: Request, res: Response) {
  res.json(await service.listPayments(req.query as unknown as ListPaymentsQuery, { companyId: companyOf(req) }));
}

export async function openDocuments(req: Request, res: Response) {
  const query = req.query as unknown as OpenDocumentsQuery;
  res.json(await service.listOpenDocuments(query.partyType, query.partyId, { companyId: companyOf(req) }));
}

export async function get(req: Request, res: Response) {
  res.json(await service.getPayment(id(req), { companyId: companyOf(req) }));
}

/** GET /payments/:id/receipt.pdf: the non-fiscal PAYMENT RECEIPT of a customer payment. */
export async function receipt(req: Request, res: Response) {
  const companyId = companyOf(req);
  const payment = await service.getPayment(id(req), { companyId });
  if (payment.partyType !== 'CUSTOMER') {
    throw new AppError(422, 'RECEIPT_NOT_AVAILABLE', 'A payment receipt is only printed for money received from a customer');
  }
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { tradeName: true, tin: true, addressLine1: true, addressLine2: true } });
  const method = await prisma.code.findFirst({ where: { cls: '07', cd: payment.methodCd }, select: { name: true } });
  const pdf = await renderPaymentReceiptPdf(
    payment,
    { tradeName: company.tradeName, tin: company.tin ?? '', address: [company.addressLine1, company.addressLine2].filter(Boolean).join(', ') },
    method?.name ?? payment.methodCd,
  );
  await auditService.record(prisma, { userId: req.user!.id, action: 'EXPORT', entity: 'PartyPayment', entityId: payment.id, after: { document: 'receipt.pdf' }, ip: req.ip });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="payment-receipt-${payment.paymentNo}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}

export async function listBankAccounts(req: Request, res: Response) {
  res.json({ data: await accounts.listBankAccounts({ companyId: companyOf(req) }, req.query.includeInactive === 'true') });
}
export async function createBankAccount(req: Request, res: Response) {
  res.status(201).json(await accounts.createBankAccount(req.body as BankAccountInput, actor(req)));
}
export async function updateBankAccount(req: Request, res: Response) {
  res.json(await accounts.updateBankAccount(id(req), req.body as BankAccountInput, actor(req)));
}
export async function setBankAccountActive(req: Request, res: Response) {
  res.json(await accounts.setBankAccountActive(id(req), (req.body as { active: boolean }).active, actor(req)));
}
