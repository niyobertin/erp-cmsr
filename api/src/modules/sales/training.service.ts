import { Prisma } from '@prisma/client';
import {
  addDaysIso,
  receiptLabel,
  toKigaliIsoDate,
  type ListTrainingInvoicesQuery,
  type SalesInvoiceListDto,
} from '@cmsr/shared';
import { prisma } from '../../lib/prisma.js';

type TrainingInvoiceContext = { companyId: string; branchId: string };

export async function listTrainingInvoices(
  query: ListTrainingInvoicesQuery,
  ctx: TrainingInvoiceContext,
): Promise<SalesInvoiceListDto> {
  const where: Prisma.SalesInvoiceWhereInput = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    salesType: 'TRAINING',
    ...(query.status ? { status: query.status } : {}),
    ...(query.label ? { receiptType: query.label === 'TR' ? 'REFUND' : 'SALE' } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
    ...(query.from || query.to
      ? {
          salesDate: {
          ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
          ...(query.to
            ? { lt: new Date(`${addDaysIso(query.to, 1)}T00:00:00.000Z`) }
            : {}),
          },
        }
      : {}),
  };
  if (query.q) {
    const text = query.q.trim();
    const alternatives: Prisma.SalesInvoiceWhereInput[] = [
      { custName: { contains: text, mode: 'insensitive' } },
      { custTin: { contains: text } },
    ];
    const invoiceNo = Number(text);
    if (Number.isFinite(invoiceNo)) alternatives.push({ invcNo: invoiceNo });
    where.OR = alternatives;
  }

  const page = query.page;
  const pageSize = query.pageSize;
  const [rows, total] = await Promise.all([
    prisma.salesInvoice.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { confirmedAt: 'desc' },
    }),
    prisma.salesInvoice.count({ where }),
  ]);
  const issuers = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((row) => row.issuedById))] } },
    select: { id: true, username: true, fullName: true },
  });
  const issuerName = new Map(
    issuers.map((issuer) => [issuer.id, issuer.fullName || issuer.username]),
  );

  return {
    data: rows.map((invoice) => ({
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
      issuedBy: issuerName.get(invoice.issuedById) ?? '',
      printedAt: invoice.printedAt?.toISOString() ?? null,
      createdAt: invoice.createdAt.toISOString(),
    })),
    page,
    pageSize,
    total,
  };
}
