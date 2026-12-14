import { Prisma, type PrismaClient } from '@prisma/client';
import {
  receiptLabel,
  toKigaliIsoDate,
  type ConvertProformaInput,
  type CreateProforma,
  type CreateSale,
  type CreatedProformaDto,
  type CreatedSaleDto,
  type ListProformasQuery,
  type ProformaDetailDto,
  type ProformaListDto,
  type ProformaPriceChangeDto,
  type SalesInvoiceDto,
} from '@cmsr/shared';
import { renderInvoicePdf } from './invoicePdf.js';
import { sendMail } from '../../lib/mailer.js';
import { prisma } from '../../lib/prisma.js';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import * as sales from './sales.service.js';

type ProformaContext = Pick<
  sales.SaleContext,
  'userId' | 'companyId' | 'branchId' | 'deviceId' | 'ip' | 'canOverridePrice'
>;

async function findProformaRecord(
  invoiceId: string,
  ctx: Pick<ProformaContext, 'companyId' | 'branchId'>,
) {
  const invoice = await prisma.salesInvoice.findFirst({
    where: {
      id: invoiceId,
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      salesType: 'PROFORMA',
    },
    include: {
      lines: { orderBy: { itemSeq: 'asc' } },
      proformaMeta: true,
    },
  });
  if (!invoice) throw new AppError(404, 'PROFORMA_NOT_FOUND', 'Proforma not found');
  const meta = invoice.proformaMeta;
  if (!meta) throw new AppError(404, 'PROFORMA_NOT_FOUND', 'Proforma not found');
  return { ...invoice, proformaMeta: meta };
}

function toListDto(
  invoice: Awaited<ReturnType<typeof findProformaRecord>>,
  issuedBy: string,
): SalesInvoiceDto & {
  validUntil: string;
  proformaStatus: 'OPEN' | 'CONVERTED' | 'EXPIRED';
  convertedInvoiceId: string | null;
} {
  const { proformaMeta } = invoice;
  return {
    id: invoice.id,
    invcNo: invoice.invcNo,
    branchId: invoice.branchId,
    deviceId: invoice.deviceId,
    salesType: invoice.salesType,
    receiptType: invoice.receiptType,
    label: receiptLabel(invoice.salesType, invoice.receiptType),
    originalInvoiceId: invoice.originalInvoiceId,
    status: invoice.status,
    customerId: invoice.customerId,
    custTin: invoice.custTin,
    custName: invoice.custName,
    custMobile: invoice.custMobile,
    purchaseCode: invoice.purchaseCode,
    paymentTypeCd: invoice.paymentTypeCd,
    salesDate: toKigaliIsoDate(invoice.salesDate),
    dueDate: invoice.dueDate ? toKigaliIsoDate(invoice.dueDate) : null,
    openBalance: invoice.openBalance.toFixed(2),
    confirmedAt: invoice.confirmedAt?.toISOString() ?? null,
    totals: {
      totItemCnt: invoice.totItemCnt,
      taxblAmtA: invoice.taxblAmtA.toFixed(2),
      taxblAmtB: invoice.taxblAmtB.toFixed(2),
      taxblAmtC: invoice.taxblAmtC.toFixed(2),
      taxblAmtD: invoice.taxblAmtD.toFixed(2),
      taxRtA: invoice.taxRtA.toFixed(2),
      taxRtB: invoice.taxRtB.toFixed(2),
      taxRtC: invoice.taxRtC.toFixed(2),
      taxRtD: invoice.taxRtD.toFixed(2),
      taxAmtA: invoice.taxAmtA.toFixed(2),
      taxAmtB: invoice.taxAmtB.toFixed(2),
      taxAmtC: invoice.taxAmtC.toFixed(2),
      taxAmtD: invoice.taxAmtD.toFixed(2),
      totTaxblAmt: invoice.totTaxblAmt.toFixed(2),
      totTaxAmt: invoice.totTaxAmt.toFixed(2),
      totAmt: invoice.totAmt.toFixed(2),
      totDiscount: invoice.totDiscount.toFixed(2),
    },
    rraResultCd: invoice.rraResultCd,
    rraResultMsg: invoice.rraResultMsg,
    remark: invoice.remark,
    issuedBy,
    printedAt: invoice.printedAt?.toISOString() ?? null,
    createdAt: invoice.createdAt.toISOString(),
    validUntil: toKigaliIsoDate(proformaMeta.validUntil),
    proformaStatus: proformaMeta.status,
    convertedInvoiceId: proformaMeta.convertedInvoiceId,
  };
}

export async function createProforma(
  input: CreateProforma,
  ctx: ProformaContext,
  idempotencyKey: string,
): Promise<CreatedProformaDto> {
  const created = await sales.createProforma(input, ctx, idempotencyKey);
  const invoice = await getProforma(created.invoice.id, ctx);
  return { ...created, invoice };
}

export async function listProformas(
  query: ListProformasQuery,
  ctx: Pick<ProformaContext, 'companyId' | 'branchId'>,
): Promise<ProformaListDto> {
  const pageSize = Math.min(query.pageSize, 100);
  const where: Prisma.SalesInvoiceWhereInput = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    salesType: 'PROFORMA',
    ...(query.status ? { proformaMeta: { is: { status: query.status } } } : {}),
  };
  if (query.q) {
    const q = query.q.trim();
    const number = Number(q);
    const alternatives: Prisma.SalesInvoiceWhereInput[] = [
      { custName: { contains: q, mode: 'insensitive' } },
      { custTin: { contains: q } },
    ];
    if (q !== '' && Number.isFinite(number)) alternatives.push({ invcNo: number });
    where.OR = alternatives;
  }
  const [rows, total] = await Promise.all([
    prisma.salesInvoice.findMany({
      where,
      skip: (query.page - 1) * pageSize,
      take: pageSize,
      orderBy: { confirmedAt: 'desc' },
      include: { proformaMeta: true, lines: { orderBy: { itemSeq: 'asc' } } },
    }),
    prisma.salesInvoice.count({ where }),
  ]);
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((row) => row.issuedById) } },
    select: { id: true, username: true, fullName: true },
  });
  const userById = new Map(users.map((user) => [user.id, user]));
  return {
    data: rows.flatMap((row) => {
      const meta = row.proformaMeta;
      if (!meta) return [];
      const user = userById.get(row.issuedById);
      return [toListDto({ ...row, proformaMeta: meta }, user?.fullName || user?.username || '')];
    }),
    page: query.page,
    pageSize,
    total,
  };
}

export async function getProforma(
  invoiceId: string,
  ctx: Pick<ProformaContext, 'companyId' | 'branchId'>,
): Promise<ProformaDetailDto> {
  const invoice = await findProformaRecord(invoiceId, ctx);
  const detail = await sales.getInvoiceDetail(invoiceId, {
    companyId: ctx.companyId,
    branchIds: [ctx.branchId],
  });
  return {
    ...detail,
    validUntil: toKigaliIsoDate(invoice.proformaMeta.validUntil),
    proformaStatus: invoice.proformaMeta.status,
    convertedInvoiceId: invoice.proformaMeta.convertedInvoiceId,
  };
}

function saleInputFromProforma(
  invoice: Awaited<ReturnType<typeof findProformaRecord>>,
): CreateSale {
  return {
    customerId: invoice.customerId ?? undefined,
    custTin: invoice.custTin ?? undefined,
    custName: invoice.custName ?? undefined,
    custMobile: invoice.custMobile ?? undefined,
    purchaseCode: invoice.purchaseCode ?? undefined,
    warehouseId: invoice.warehouseId,
    remark: invoice.remark ?? undefined,
    lines: invoice.lines.map((line) => ({
      itemId: line.itemId,
      qty: line.qty.toFixed(3),
      discountRate: Number(line.discountRate.toString()),
    })),
    payments: [],
  };
}

export async function convertProforma(
  invoiceId: string,
  payments: ConvertProformaInput,
  confirmPriceChanges: boolean,
  ctx: ProformaContext,
  idempotencyKey: string,
): Promise<CreatedSaleDto> {
  await expireOpenProformas();
  const invoice = await findProformaRecord(invoiceId, ctx);
  if (invoice.proformaMeta.status !== 'OPEN') {
    throw new AppError(
      409,
      'PROFORMA_NOT_OPEN',
      'Only an open proforma can be converted to a sale',
    );
  }
  const saleInput = saleInputFromProforma(invoice);
  const quote = await sales.quote(saleInput, ctx, { requirePayment: false });
  const priceChanges: ProformaPriceChangeDto[] = quote.lines.flatMap((line, index) => {
    const previous = invoice.lines[index];
    if (!previous) return [];
    if (
      previous.unitPrice.toFixed(2) === line.unitPrice &&
      previous.totalAmt.toFixed(2) === line.totalAmt
    )
      return [];
    return [
      {
        itemId: line.itemId,
        itemName: line.itemName,
        quantity: line.qty,
        previousUnitPrice: previous.unitPrice.toFixed(2),
        currentUnitPrice: line.unitPrice,
        previousTotal: previous.totalAmt.toFixed(2),
        currentTotal: line.totalAmt,
      },
    ];
  });
  if (priceChanges.length > 0 && !confirmPriceChanges) {
    throw new AppError(
      409,
      'PROFORMA_PRICE_CHANGES',
      'Current prices differ from this proforma. Review the price changes and confirm conversion.',
      { priceChanges, currentTotal: quote.totals.totAmt },
    );
  }
  const expectedLinePrices = quote.lines.map((line) => ({
    itemId: line.itemId,
    unitPrice: line.unitPrice,
    totalAmt: line.totalAmt,
    discountRate: line.discountRate,
    taxTyCd: line.taxTyCd,
  }));
  return sales.createSaleFromProforma(
    { ...saleInput, payments: payments.payments, overrideToken: payments.overrideToken },
    ctx,
    idempotencyKey,
    invoiceId,
    expectedLinePrices,
  );
}

export async function proformaPdf(
  invoiceId: string,
  ctx: Pick<ProformaContext, 'companyId' | 'branchId'>,
): Promise<{ buffer: Buffer; invoiceNo: number }> {
  const invoice = await findProformaRecord(invoiceId, ctx);
  const { input } = await sales.invoiceTemplate(invoiceId, {
    companyId: ctx.companyId,
    branchIds: [ctx.branchId],
  });
  return { buffer: await renderInvoicePdf(input, 'A4'), invoiceNo: invoice.invcNo };
}

export async function emailProforma(
  invoiceId: string,
  to: string,
  ctx: Pick<ProformaContext, 'companyId' | 'branchId'>,
): Promise<void> {
  const { buffer: pdf, invoiceNo } = await proformaPdf(invoiceId, ctx);
  const invoice = await findProformaRecord(invoiceId, ctx);
  await sendMail({
    to,
    subject: `Proforma ${invoiceNo}`,
    text: `Please find attached proforma ${invoice.invcNo}, valid until ${toKigaliIsoDate(invoice.proformaMeta.validUntil)}.`,
    html: `<p>Please find attached proforma <strong>${invoice.invcNo}</strong>, valid until ${toKigaliIsoDate(invoice.proformaMeta.validUntil)}.</p>`,
    attachments: [
      {
        filename: `proforma-${invoice.invcNo}.pdf`,
        content: pdf,
        contentType: 'application/pdf',
      },
    ],
  });
}

/** Expires open proformas after their Kigali validity date; safe to run from a nightly worker. */
export async function expireOpenProformas(
  db: PrismaClient = prisma,
  now: Date = new Date(),
): Promise<number> {
  const today = new Date(`${toKigaliIsoDate(now)}T00:00:00.000Z`);
  return db.$transaction(async (tx) => {
    const candidates = await tx.proformaMeta.findMany({
      where: { status: 'OPEN', validUntil: { lt: today } },
      select: { invoiceId: true },
    });
    let expired = 0;
    for (const candidate of candidates) {
      const result = await tx.proformaMeta.updateMany({
        where: { invoiceId: candidate.invoiceId, status: 'OPEN', validUntil: { lt: today } },
        data: { status: 'EXPIRED' },
      });
      if (result.count === 0) continue;
      expired += result.count;
      await auditService.record(tx, {
        userId: undefined,
        action: 'UPDATE',
        entity: 'ProformaMeta',
        entityId: candidate.invoiceId,
        before: { status: 'OPEN' },
        after: { status: 'EXPIRED' },
      });
    }
    return expired;
  });
}
