import type { Request, Response } from 'express';
import type { Prisma } from '@prisma/client';
import {
  PERMISSIONS,
  type CreateSale,
  type ListInvoicesQuery,
  type PrintInvoiceInput,
  type StockCheckQuery,
  type RefundSaleInput,
} from '@cmsr/shared';
import { getRolePermissions } from '../../lib/permissionCache.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, tenantContext } from '../../lib/tenant.js';
import { printInvoice } from '../printing/print.service.js';
import { checkStock } from './stockCheck.service.js';
import * as sales from './sales.service.js';
import { saleWarehouseId } from './warehouse.js';
import { renderInvoicePdf } from './invoicePdf.js';
import * as copies from './copy.service.js';

/** GET /sales/stock-check: POS pre-validation of the cart against the branch stock (no locks). */
export async function stockCheck(req: Request, res: Response) {
  const query = req.query as unknown as StockCheckQuery;
  const companyId = requireCompany(tenantContext(req));
  const result = await prisma.$transaction(async (tx) => {
    const warehouseId = await saleWarehouseId(tx, {
      branchId: req.branchId!,
      companyId,
      warehouseId: query.warehouseId,
    });
    return checkStock(tx, { companyId, warehouseId, lines: query.lines });
  });
  res.json(result);
}

export async function saleContext(req: Request): Promise<sales.SaleContext> {
  const ctx = tenantContext(req);
  const held = req.user!.roleId ? await getRolePermissions(req.user!.roleId) : new Set<string>();
  return {
    userId: ctx.userId,
    companyId: requireCompany(ctx),
    branchId: req.branchId!,
    deviceId: req.deviceId!,
    ip: ctx.ip,
    canOverridePrice: held.has(PERMISSIONS.SALES_DISCOUNT_OVERRIDE),
    shiftId: req.shiftId,
  };
}

/** POST /sales/quote: priced and taxed cart, nothing saved. */
export async function quote(req: Request, res: Response) {
  res.json(
    await sales.quote(
      req.body as CreateSale,
      { ...(await saleContext(req)), deviceId: req.deviceId ?? '' },
      // A cart without payments is priced only (the wholesale screen quotes before choosing how to pay).
      { requirePayment: (req.body as CreateSale).payments.length > 0 },
    ),
  );
}

/** POST /sales/invoices: Normal Sale, signed by the VSDC before anything prints. */
export async function create(req: Request, res: Response) {
  const result = await sales.createSale(
    req.body as CreateSale,
    await saleContext(req),
    req.header('idempotency-key')!.trim(),
  );
  res.status(201).json(result);
}

/** POST /sales/invoices/:id/refund: Normal Refund (NR) wizard. */
export async function refund(req: Request, res: Response) {
  const ctx = tenantContext(req);
  const companyId = requireCompany(ctx);
  const body = req.body as RefundSaleInput;
  const result = await sales.refundSale(
    req.params.id as string,
    {
      userId: ctx.userId,
      companyId,
      branchId: req.branchId!,
      deviceId: req.deviceId!,
      shiftId: req.shiftId,
    } as sales.SaleContext,
    req.header('idempotency-key')!.trim(),
    body.lines,
    body.refundReasonCd,
    body.justification,
    body.recipientName,
    body.payments,
  );
  res.status(201).json(result);
}

/** GET /api/v1/invoices: list invoices with pagination (CMSR-50). */
export async function list(req: Request, res: Response) {
  const query = req.query as unknown as ListInvoicesQuery;
  const page = Math.max(1, query.page ?? 1) | 0;
  const pageSize = Math.max(1, Math.min(query.pageSize ?? 50, 200)) | 0;
  const companyId = requireCompany(tenantContext(req));
  const where: Prisma.SalesInvoiceWhereInput = {
    companyId,
    branchId: req.branchId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.label
      ? {
          salesType: query.label.startsWith('N')
            ? 'NORMAL'
            : query.label.startsWith('C')
              ? 'COPY'
              : query.label.startsWith('T')
                ? 'TRAINING'
                : 'PROFORMA',
          receiptType: query.label.endsWith('R') ? 'REFUND' : 'SALE',
        }
      : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
    // CMSR-55: credit invoices (a credit part was recorded) and invoices still owing money.
    ...(query.creditOnly ? { dueDate: { not: null } } : {}),
    ...(query.openBalance ? { openBalance: { gt: 0 } } : {}),
  };
  if (query.q) {
    const q = query.q.trim();
    const number = Number(q);
    const alternatives: Prisma.SalesInvoiceWhereInput[] = [
      { custName: { contains: q } },
      { custTin: { contains: q } },
    ];
    if (q !== '' && Number.isFinite(number)) alternatives.push({ invcNo: number });
    where.OR = alternatives;
  }
  const [rows, total] = await Promise.all([
    prisma.salesInvoice.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { confirmedAt: 'desc' },
      include: { lines: true, payments: true, signature: true },
    }),
    prisma.salesInvoice.count({ where }),
  ]);
  // The list answers with the same DTO the back office reads everywhere (totals, openBalance, dueDate), never raw rows.
  const issuers = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((row) => row.issuedById))] } },
    select: { id: true, username: true, fullName: true },
  });
  const issuerName = new Map(issuers.map((issuer) => [issuer.id, issuer.fullName || issuer.username]));
  res.json({
    data: rows.map((row) => sales.toDetailDto(row, row.signature, null, null, issuerName.get(row.issuedById) ?? '')),
    page,
    pageSize,
    total,
  });
}

/** GET /api/v1/invoices/:id: get a single invoice (CMSR-50). */
export async function get(req: Request, res: Response) {
  const id = req.params.id as string;
  const companyId = requireCompany(tenantContext(req));
  const invoice = await sales.getInvoiceDetail(id, {
    companyId,
    branchIds: req.branchId ? [req.branchId] : [],
  });
  res.json(invoice);
}

/** GET /sales/invoices/:id/receipt.pdf?format=A4|MM80: the signed invoice document. */
export async function pdf(req: Request, res: Response) {
  const ctx = tenantContext(req);
  const format = (req.query.format as 'A4' | 'MM80' | undefined) ?? 'A4';
  const template = await sales.invoiceTemplate(req.params.id as string, {
    companyId: requireCompany(ctx),
    branchIds: req.branchId ? [req.branchId] : [],
  });
  const invoice = await prisma.salesInvoice.findUniqueOrThrow({
    where: { id: req.params.id as string },
    select: { invcNo: true, salesType: true, receiptType: true },
  });
  const label = `${invoice.salesType === 'NORMAL' ? 'N' : invoice.salesType === 'COPY' ? 'C' : invoice.salesType === 'TRAINING' ? 'T' : 'P'}${invoice.receiptType === 'SALE' ? 'S' : 'R'}`;
  const pdf = await renderInvoicePdf(template.input, format);
  res.setHeader('Content-Type', 'application/pdf');
  const suffix = format === 'MM80' ? '80mm' : 'A4';
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="invoice-${label}-${invoice.invcNo}-${suffix}.pdf"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}

/** POST /sales/invoices/:id/print: the first print of the original receipt (ESC/POS or browser). */
export async function printReceipt(req: Request, res: Response) {
  const ctx = tenantContext(req);
  const result = await printInvoice(req.params.id as string, req.body as PrintInvoiceInput, {
    companyId: requireCompany(ctx),
    branchId: req.branchId!,
    userId: ctx.userId,
    ip: ctx.ip,
  });
  res.json(result);
}

/** POST /sales/invoices/:id/copy: create and sign a CS/CR receipt for an approved NS/NR. */
export async function createCopy(req: Request, res: Response) {
  const ctx = tenantContext(req);
  const result = await copies.createInvoiceCopy(
    req.params.id as string,
    {
      userId: ctx.userId,
      companyId: requireCompany(ctx),
      branchId: req.branchId!,
      deviceId: req.deviceId!,
      ip: ctx.ip,
    },
    req.header('idempotency-key')!.trim(),
  );
  res.status(201).json(result);
}

/** GET /sales/invoices/:id/copies: copy history with operator and VSDC counters. */
export async function listCopies(req: Request, res: Response) {
  const ctx = tenantContext(req);
  res.json(
    await copies.listInvoiceCopies(req.params.id as string, {
      companyId: requireCompany(ctx),
      branchId: req.branchId!,
    }),
  );
}
