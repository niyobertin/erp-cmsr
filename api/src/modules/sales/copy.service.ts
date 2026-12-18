import { createHash } from 'node:crypto';
import { requireTin } from '../../lib/tin.js';
import { Prisma } from '@prisma/client';
import {
  Decimal,
  isVsdcSuccess,
  receiptLabel,
  toVsdcDateTime,
  type CreatedSaleDto,
  type InvoiceCopyDto,
  type InvoiceStatus,
} from '@cmsr/shared';
import { renderText, type ReceiptLabel } from '@cmsr/receipt-renderer';
import type { SaveSalesResponse, VsdcResponse } from '@cmsr/vsdc-types';
import * as auditService from '../../lib/auditService.js';
import { AppError, vsdcResultError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import * as journal from '../journal/journal.service.js';
import { saveFromSaveSales } from '../receipts/signature.service.js';
import { clientFor } from '../rra/rra.service.js';
import { receiptHtml } from './receiptHtml.js';
import {
  buildReceiptInput,
  loadReceiptContext,
  nextSaleInvcNo,
  publishApproved,
  SAVE_SALES_PATH,
  toDetailDto,
  toSaveSalesBody,
  toSaveSalesBodyNR,
  type InvoiceWithLines, refundedSaleReference } from './sales.service.js';

type CopyContext = {
  userId: string;
  companyId: string;
  branchId: string;
  deviceId: string;
  ip?: string;
};

type SourceInvoice = Prisma.SalesInvoiceGetPayload<{
  include: { lines: true; payments: true; signature: true };
}>;

const record = (value: Prisma.JsonValue | null): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;

async function reconstructSourceRequest(
  original: SourceInvoice,
  ctx: CopyContext,
): Promise<Record<string, unknown>> {
  const [company, branch, issuer] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: original.companyId } }),
    prisma.branch.findUniqueOrThrow({ where: { id: original.branchId } }),
    prisma.user.findUnique({
      where: { id: original.issuedById },
      select: { username: true, fullName: true },
    }),
  ]);
  if (!issuer)
    throw new AppError(409, 'COPY_SOURCE_INVALID', 'The original invoice issuer is unavailable');

  const context = {
    company,
    branch,
    user: issuer,
  };
  if (original.receiptType === 'SALE')
    return toSaveSalesBody(original as InvoiceWithLines, context) as unknown as Record<
      string,
      unknown
    >;

  if (!original.originalInvoiceId)
    throw new AppError(409, 'COPY_SOURCE_INVALID', 'The original refund has no linked sale');
  const sale = await prisma.salesInvoice.findFirst({
    where: {
      id: original.originalInvoiceId,
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      salesType: 'NORMAL',
      receiptType: 'SALE',
    },
    select: { invcNo: true },
  });
  if (!sale)
    throw new AppError(409, 'COPY_SOURCE_INVALID', 'The original refund sale is unavailable');
  return toSaveSalesBodyNR(original as InvoiceWithLines, {
    ...context,
    originalInvcNo: sale.invcNo,
    refundReasonCd: original.refundReasonCd,
  }) as unknown as Record<string, unknown>;
}

async function markFailed(invoiceId: string, resultCd: string | null, resultMsg: string) {
  await prisma.salesInvoice.update({
    where: { id: invoiceId },
    data: {
      status: 'FAILED',
      rraResultCd: resultCd,
      rraResultMsg: resultMsg.slice(0, 500),
      idempotencyKey: null,
    },
  });
}

async function completeSignedCopy(
  invoiceId: string,
  response: VsdcResponse<SaveSalesResponse>,
  ctx: CopyContext,
): Promise<CreatedSaleDto> {
  let approved;
  try {
    approved = await prisma.$transaction(async (tx) => {
      const pending = await tx.salesInvoice.findFirst({
        where: {
          id: invoiceId,
          companyId: ctx.companyId,
          branchId: ctx.branchId,
          salesType: 'COPY',
          status: 'PENDING_SIGNATURE',
        },
        include: { lines: true, payments: true, signature: true },
      });
      if (!pending)
        throw new AppError(409, 'COPY_NOT_PENDING', 'This copy is no longer awaiting signature');
      if (!pending.originalInvoiceId)
        throw new AppError(
          409,
          'COPY_SOURCE_INVALID',
          'The copy is not linked to an original invoice',
        );

      const original = await tx.salesInvoice.findFirst({
        where: {
          id: pending.originalInvoiceId,
          companyId: ctx.companyId,
          branchId: ctx.branchId,
          salesType: 'NORMAL',
        },
        include: { signature: true },
      });
      if (!original?.signature)
        throw new AppError(
          409,
          'COPY_SOURCE_INVALID',
          'The original signed receipt is unavailable',
        );

      const label = receiptLabel('COPY', pending.receiptType) as ReceiptLabel;
      const { signature } = await saveFromSaveSales(tx, {
        invoiceId,
        deviceId: pending.deviceId,
        label,
        response,
        userId: ctx.userId,
      });
      const invoice = await tx.salesInvoice.update({
        where: { id: invoiceId },
        data: { status: 'APPROVED' },
        include: { lines: true, payments: true, signature: true },
      });
      const receiptContext = await loadReceiptContext(tx, invoice);
      const input = buildReceiptInput(invoice, signature, receiptContext);
      if (pending.receiptType === 'REFUND')
        input.refOriginalSdcReceiptNo = await refundedSaleReference(tx, invoice);
      const text = renderText(input);
      const entry = await journal.append(tx, {
        deviceId: invoice.deviceId,
        invoiceId: invoice.id,
        label,
        text,
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'SalesInvoice',
        entityId: invoice.id,
        after: {
          invcNo: invoice.invcNo,
          label,
          originalInvoiceId: original.id,
          rcptNo: signature.rcptNo,
          totRcptNo: signature.totRcptNo,
        },
        ip: ctx.ip,
      });
      return { invoice, signature, text, journalEntryId: entry.id.toString() };
    });
  } catch (error) {
    logger.error({ err: error, invoiceId }, 'A signed copy could not be finished');
    throw new AppError(
      500,
      'COPY_NOT_COMPLETED',
      'The VSDC signed the copy but it could not be finished. Retry the same request; it will not be signed twice.',
      { invoiceId, cause: error instanceof Error ? error.message : String(error) },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: approved.invoice.issuedById },
    select: { username: true, fullName: true },
  });
  const label = receiptLabel('COPY', approved.invoice.receiptType);
  publishApproved({
    branchId: approved.invoice.branchId,
    invoiceId: approved.invoice.id,
    invcNo: approved.invoice.invcNo,
    label,
    totAmt: approved.invoice.totAmt.toFixed(2),
  });
  return {
    invoice: toDetailDto(
      approved.invoice,
      approved.signature,
      approved.journalEntryId,
      approved.text,
      user?.fullName || user?.username || '',
    ),
    receiptText: approved.text,
    receiptHtml: await receiptHtml(approved.text, approved.signature.qrPayload),
    change: new Decimal(0).toFixed(2),
  };
}

/** Create and sign a CS/CR copy without repricing, stock checks, stock movements or accounting. */
export async function createInvoiceCopy(
  originalId: string,
  ctx: CopyContext,
  idempotencyKey: string,
): Promise<CreatedSaleDto> {
  const invoiceKey = `copy-${createHash('sha256')
    .update(`${ctx.companyId}:${idempotencyKey}`)
    .digest('hex')}`;
  const previous = await prisma.salesInvoice.findUnique({
    where: { idempotencyKey: invoiceKey },
    select: {
      id: true,
      companyId: true,
      branchId: true,
      originalInvoiceId: true,
      status: true,
      vsdcResponse: true,
    },
  });
  if (
    previous &&
    previous.companyId === ctx.companyId &&
    previous.branchId === ctx.branchId &&
    previous.originalInvoiceId === originalId &&
    previous.status === 'PENDING_SIGNATURE' &&
    previous.vsdcResponse
  ) {
    return completeSignedCopy(
      previous.id,
      previous.vsdcResponse as unknown as VsdcResponse<SaveSalesResponse>,
      ctx,
    );
  }

  const source = await prisma.salesInvoice.findFirst({
    where: {
      id: originalId,
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      status: 'APPROVED',
      salesType: 'NORMAL',
      receiptType: { in: ['SALE', 'REFUND'] },
    },
    include: { lines: { orderBy: { itemSeq: 'asc' } }, payments: true, signature: true },
  });
  if (!source)
    throw new AppError(
      409,
      'COPY_SOURCE_INVALID',
      'Only an approved NS or NR invoice can be copied',
    );
  if (!source.confirmedAt || !source.signature)
    throw new AppError(409, 'COPY_SOURCE_INVALID', 'The original signed receipt is unavailable');
  const sourceBody = record(source.vsdcRequest) ?? (await reconstructSourceRequest(source, ctx));

  const draft = await prisma.$transaction(async (tx) => {
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "SalesInvoice"
      WHERE "id" = ${originalId}::uuid
        AND "companyId" = ${ctx.companyId}::uuid
        AND "branchId" = ${ctx.branchId}::uuid
      FOR UPDATE`;
    if (!locked) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    const original = await tx.salesInvoice.findFirst({
      where: {
        id: originalId,
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        status: 'APPROVED',
        salesType: 'NORMAL',
        receiptType: { in: ['SALE', 'REFUND'] },
      },
      include: { lines: { orderBy: { itemSeq: 'asc' } }, payments: true, signature: true },
    });
    if (!original)
      throw new AppError(
        409,
        'COPY_SOURCE_INVALID',
        'Only an approved NS or NR invoice can be copied',
      );
    if (!original.confirmedAt || !original.signature)
      throw new AppError(409, 'COPY_SOURCE_INVALID', 'The original signed receipt is unavailable');
    const invcNo = await nextSaleInvcNo(tx, ctx.deviceId);
    const now = new Date();
    const body: Record<string, unknown> = {
      ...sourceBody,
      invcNo,
      orgInvcNo: original.invcNo,
      salesTyCd: 'C',
      cfmDt: toVsdcDateTime(now),
    };
    const invoice = await tx.salesInvoice.create({
      data: {
        companyId: original.companyId,
        branchId: original.branchId,
        deviceId: ctx.deviceId,
        warehouseId: original.warehouseId,
        invcNo,
        salesType: 'COPY',
        receiptType: original.receiptType,
        status: 'PENDING_SIGNATURE',
        originalInvoiceId: original.id,
        customerId: original.customerId,
        custTin: original.custTin,
        custName: original.custName,
        custMobile: original.custMobile,
        purchaseCode: original.purchaseCode,
        paymentTypeCd: original.paymentTypeCd,
        salesDate: original.salesDate,
        confirmedAt: now,
        stockReleasedAt: original.stockReleasedAt,
        refundedAt: original.refundedAt,
        refundReasonCd: original.refundReasonCd,
        totItemCnt: original.totItemCnt,
        taxblAmtA: original.taxblAmtA,
        taxblAmtB: original.taxblAmtB,
        taxblAmtC: original.taxblAmtC,
        taxblAmtD: original.taxblAmtD,
        taxRtA: original.taxRtA,
        taxRtB: original.taxRtB,
        taxRtC: original.taxRtC,
        taxRtD: original.taxRtD,
        taxAmtA: original.taxAmtA,
        taxAmtB: original.taxAmtB,
        taxAmtC: original.taxAmtC,
        taxAmtD: original.taxAmtD,
        totTaxblAmt: original.totTaxblAmt,
        totTaxAmt: original.totTaxAmt,
        totAmt: original.totAmt,
        totDiscount: original.totDiscount,
        zReportNo: original.zReportNo,
        remark: original.remark,
        issuedById: ctx.userId,
        idempotencyKey: invoiceKey,
        vsdcRequest: body as Prisma.InputJsonValue,
        lines: {
          create: original.lines.map((line) => ({
            itemSeq: line.itemSeq,
            itemId: line.itemId,
            itemCd: line.itemCd,
            itemClsCd: line.itemClsCd,
            itemName: line.itemName,
            barcode: line.barcode,
            pkgUnitCd: line.pkgUnitCd,
            pkg: line.pkg,
            qtyUnitCd: line.qtyUnitCd,
            qty: line.qty,
            unitPrice: line.unitPrice,
            supplyAmt: line.supplyAmt,
            discountRate: line.discountRate,
            discountAmt: line.discountAmt,
            taxTyCd: line.taxTyCd,
            taxableAmt: line.taxableAmt,
            taxAmt: line.taxAmt,
            totalAmt: line.totalAmt,
            costAmt: line.costAmt,
            refundedQty: line.refundedQty,
          })),
        },
        payments: {
          create: original.payments.map((payment) => ({
            methodCd: payment.methodCd,
            amount: payment.amount,
            reference: payment.reference,
          })),
        },
      },
      include: { lines: true, payments: true, signature: true },
    });
    return { invoice, body };
  });

  const [company, branch, device] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { tin: true } }),
    prisma.branch.findUniqueOrThrow({ where: { id: ctx.branchId }, select: { bhfId: true } }),
    prisma.device.findUniqueOrThrow({
      where: { id: ctx.deviceId },
      select: { id: true, vsdcBaseUrl: true },
    }),
  ]);
  let response: VsdcResponse<SaveSalesResponse>;
  try {
    response = await clientFor({
      id: device.id,
      vsdcBaseUrl: device.vsdcBaseUrl,
      tin: requireTin(company.tin),
      bhfId: branch.bhfId,
    }).call<SaveSalesResponse>(SAVE_SALES_PATH, draft.body);
  } catch (error) {
    if (error instanceof VsdcUnavailableError) {
      await markFailed(draft.invoice.id, null, error.message);
      throw new AppError(
        503,
        'VSDC_UNAVAILABLE',
        'The VSDC did not answer, so the copy was not signed or printed. Try again when the VSDC is available.',
        { invoiceId: draft.invoice.id },
      );
    }
    await markFailed(
      draft.invoice.id,
      null,
      error instanceof Error ? error.message : 'Signing failed',
    );
    throw error;
  }
  if (!isVsdcSuccess(response.resultCd) || response.resultCd !== '000' || !response.data) {
    await markFailed(draft.invoice.id, response.resultCd, response.resultMsg);
    const mapped = vsdcResultError(response.resultCd, response.resultMsg);
    throw new AppError(mapped.status, mapped.code, mapped.message, {
      ...(mapped.details as object),
      invoiceId: draft.invoice.id,
    });
  }

  await prisma.salesInvoice.update({
    where: { id: draft.invoice.id },
    data: { vsdcResponse: response as unknown as Prisma.InputJsonValue },
  });
  return completeSignedCopy(draft.invoice.id, response, ctx);
}

/** Copies of a branch-scoped invoice, newest first. */
export async function listInvoiceCopies(
  originalId: string,
  ctx: { companyId: string; branchId: string },
): Promise<InvoiceCopyDto[]> {
  const original = await prisma.salesInvoice.findFirst({
    where: { id: originalId, companyId: ctx.companyId, branchId: ctx.branchId },
    select: { id: true },
  });
  if (!original) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
  const copies = await prisma.salesInvoice.findMany({
    where: {
      originalInvoiceId: original.id,
      companyId: ctx.companyId,
      branchId: ctx.branchId,
      salesType: 'COPY',
    },
    include: { signature: true },
    orderBy: { createdAt: 'desc' },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: copies.map((copy) => copy.issuedById) } },
    select: { id: true, username: true, fullName: true },
  });
  const names = new Map(users.map((user) => [user.id, user.fullName || user.username]));
  return copies.map((copy) => ({
    id: copy.id,
    invcNo: copy.invcNo,
    label: receiptLabel('COPY', copy.receiptType) as 'CS' | 'CR',
    status: copy.status as InvoiceStatus,
    createdAt: copy.createdAt.toISOString(),
    issuedBy: names.get(copy.issuedById) ?? '',
    signature: copy.signature
      ? {
          rcptNo: copy.signature.rcptNo,
          totRcptNo: copy.signature.totRcptNo,
          label: copy.signature.label,
          sdcId: copy.signature.sdcId,
        }
      : null,
  }));
}
