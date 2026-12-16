/**
 * First print of the original receipt (CMSR-61, RRA #17, #18, #46, #49, #52).
 *
 * The receipt printed is the text stored in the electronic journal, byte for byte (ESC/POS encoder).
 * An original is handed over at most once, by print OR by PDF download: it is tracked on the invoice and
 * later reprints are CS/CR copies signed by the VSDC (step 37). The network write happens with no transaction open; a 60-second
 * lease (printClaimedAt) stops two tills printing the same original at once. If a lease expires, or a
 * write fails after bytes were sent, the invoice counts as printed: never risk a duplicate original.
 */
import type { PrintInvoiceResultDto } from '@cmsr/shared';
import { printerColumns, receiptColumns, type PrintInvoiceInput } from '@cmsr/shared';
import { renderInvoiceHtml, toEscPos } from '@cmsr/receipt-renderer';
import * as auditService from '../../lib/auditService.js';
import { config } from '../../lib/config.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { logoRaster } from '../../lib/printer/logoRaster.js';
import { sendToPrinter, PrinterTransportError } from '../../lib/printer/networkPrinter.js';
import { prisma } from '../../lib/prisma.js';
import { invoiceAssets } from '../sales/invoiceAssets.js';
import { renderInvoicePdf } from '../sales/invoicePdf.js';
import { invoiceTemplate } from '../sales/sales.service.js';

export type PrintContext = { companyId: string; branchId: string; userId: string; ip?: string };

/** How long a network print may hold the invoice before another request may consider it printed. */
const PRINT_LEASE_MS = 60_000;

type InvoiceForPrint = {
  id: string;
  status: string;
  receiptText: string;
  qrPayload: string | null;
};

async function loadInvoice(id: string, ctx: PrintContext): Promise<InvoiceForPrint> {
  const invoice = await prisma.salesInvoice.findFirst({
    where: { id, companyId: ctx.companyId, branchId: ctx.branchId },
    select: { id: true, status: true, signature: { select: { qrPayload: true } } },
  });
  if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
  if (invoice.status !== 'APPROVED')
    throw new AppError(
      409,
      'RECEIPT_NOT_AVAILABLE',
      'Only a signed invoice has an official receipt',
    );
  const entry = await prisma.electronicJournal.findFirst({
    where: { invoiceId: id },
    orderBy: { id: 'asc' },
    select: { text: true },
  });
  if (!entry?.text || !invoice.signature)
    throw new AppError(409, 'RECEIPT_NOT_AVAILABLE', 'The receipt has not been journaled yet');
  return {
    id,
    status: invoice.status,
    receiptText: entry.text,
    qrPayload: invoice.signature.qrPayload,
  };
}

async function pickPrinter(printerId: string | undefined, ctx: PrintContext) {
  const printer = printerId
    ? await prisma.printer.findFirst({
        where: { id: printerId, companyId: ctx.companyId, branchId: ctx.branchId },
      })
    : await prisma.printer.findFirst({
        where: { companyId: ctx.companyId, branchId: ctx.branchId, active: true, isDefault: true },
      });
  if (!printer) {
    throw printerId
      ? new AppError(404, 'PRINTER_NOT_FOUND', 'Printer not found')
      : new AppError(
          409,
          'PRINTER_NOT_CONFIGURED',
          'No default printer for this branch — add one in Settings › Printers',
        );
  }
  if (!printer.active) throw new AppError(409, 'PRINTER_INACTIVE', 'This printer is inactive');
  return printer;
}

type Claimed =
  { kind: 'claimed'; claimedAt: Date } | { kind: 'browser' | 'expired'; printedAt: Date };

/** Takes the print lease (or records a browser print) under a row lock. No external call here. */
async function claimPrint(
  id: string,
  transport: 'NETWORK' | 'BROWSER' | 'PDF',
  ctx: PrintContext,
): Promise<Claimed> {
  return prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ printedAt: Date | null; printClaimedAt: Date | null }[]>`
      SELECT "printedAt", "printClaimedAt" FROM "SalesInvoice"
      WHERE "id" = ${id}::uuid AND "companyId" = ${ctx.companyId}::uuid AND "branchId" = ${ctx.branchId}::uuid
      FOR UPDATE`;
    if (!row) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    const now = new Date();
    if (row.printedAt)
      throw new AppError(
        409,
        'ALREADY_PRINTED',
        'The original receipt was already printed; reprints are copies (CS/CR, step 37)',
      );
    if (row.printClaimedAt) {
      if (now.getTime() - row.printClaimedAt.getTime() < PRINT_LEASE_MS) {
        throw new AppError(409, 'PRINT_IN_PROGRESS', 'This receipt is already being printed');
      }
      // The lease expired: the printer may have the job. Count it as printed rather than print an original twice.
      await tx.salesInvoice.update({
        where: { id },
        data: { printedAt: row.printClaimedAt, printedById: ctx.userId, printClaimedAt: null },
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'EXPORT',
        entity: 'SalesInvoice',
        entityId: id,
        after: {
          transport: 'NETWORK',
          printedAt: row.printClaimedAt.toISOString(),
          unconfirmed: true,
        },
        reason: 'PRINT',
        ip: ctx.ip,
      });
      return { kind: 'expired', printedAt: row.printClaimedAt };
    }
    if (transport !== 'NETWORK') {
      await tx.salesInvoice.update({
        where: { id },
        data: { printedAt: now, printedById: ctx.userId },
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'EXPORT',
        entity: 'SalesInvoice',
        entityId: id,
        after: { transport, printedAt: now.toISOString() },
        reason: 'PRINT',
        ip: ctx.ip,
      });
      return { kind: 'browser', printedAt: now };
    }
    await tx.salesInvoice.update({ where: { id }, data: { printClaimedAt: now } });
    return { kind: 'claimed', claimedAt: now };
  });
}

async function releaseClaim(id: string): Promise<void> {
  await prisma.salesInvoice.update({ where: { id }, data: { printClaimedAt: null } });
}

async function markPrinted(
  id: string,
  printerId: string,
  ctx: PrintContext,
  printedAt: Date,
  options: { unconfirmed?: boolean } = {},
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.salesInvoice.update({
      where: { id },
      data: {
        printedAt,
        printedById: ctx.userId,
        printedOnPrinterId: printerId,
        printClaimedAt: null,
      },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'EXPORT',
      entity: 'SalesInvoice',
      entityId: id,
      after: {
        transport: 'NETWORK',
        printerId,
        printedAt: printedAt.toISOString(),
        ...(options.unconfirmed ? { unconfirmed: true } : {}),
      },
      reason: 'PRINT',
      ip: ctx.ip,
    });
  });
}

/** POST /sales/invoices/:id/print. */
export async function printInvoice(
  id: string,
  input: PrintInvoiceInput,
  ctx: PrintContext,
): Promise<PrintInvoiceResultDto> {
  if (input.transport === 'BROWSER') {
    // Prepare the document first: a failed render must not mark the original as printed.
    const template = await invoiceTemplate(id, {
      companyId: ctx.companyId,
      branchIds: [ctx.branchId],
    });
    const assets = await invoiceAssets();
    const receiptHtml = await renderInvoiceHtml(template.input, {
      format: input.format,
      rraLogo: assets.rra.dataUrl,
    });
    const claimed = await claimPrint(id, 'BROWSER', ctx);
    if (claimed.kind === 'claimed')
      throw new AppError(409, 'PRINT_IN_PROGRESS', 'This receipt is already being printed');
    return {
      transport: 'BROWSER',
      printedAt: claimed.printedAt.toISOString(),
      printer: null,
      format: input.format,
      receiptHtml,
    };
  }

  const invoice = await loadInvoice(id, ctx);
  const columns = receiptColumns(invoice.receiptText);
  const printer = await pickPrinter(input.printerId, ctx);
  if (columns > printerColumns(printer.width as 58 | 80)) {
    throw new AppError(
      422,
      'PRINTER_WIDTH_MISMATCH',
      `This ${printer.width} mm printer cannot print a ${columns}-column receipt; choose an 80 mm printer`,
      { printerId: printer.id, columns, printerColumns: printerColumns(printer.width as 58 | 80) },
    );
  }
  const assets = await invoiceAssets();
  const bytes = toEscPos(invoice.receiptText, {
    width: columns,
    qr: invoice.qrPayload,
    logo: logoRaster(assets.rra.png),
  });
  const claimed = await claimPrint(id, 'NETWORK', ctx);
  if (claimed.kind !== 'claimed') {
    throw new AppError(
      409,
      'ALREADY_PRINTED',
      'The original receipt was already printed; reprints are copies (CS/CR, step 37)',
    );
  }

  try {
    await sendToPrinter(bytes, {
      host: printer.host,
      port: printer.port,
      timeoutMs: config.PRINT_TIMEOUT_MS,
    });
  } catch (error) {
    if (error instanceof PrinterTransportError && error.bytesWritten) {
      // Bytes reached the printer: it may have printed. Mark it printed and never send the original again.
      await markPrinted(id, printer.id, ctx, claimed.claimedAt, { unconfirmed: true });
      logger.warn({ err: error, invoiceId: id, printerId: printer.id }, 'print unconfirmed');
      throw new AppError(
        502,
        'PRINTER_UNCONFIRMED',
        'The printer did not confirm the job; check the paper. The receipt will not be printed again.',
      );
    }
    await releaseClaim(id);
    logger.warn({ err: error, invoiceId: id, printerId: printer.id }, 'printer unreachable');
    throw new AppError(
      502,
      'PRINTER_UNREACHABLE',
      `The printer at ${printer.host}:${printer.port} did not accept the receipt`,
    );
  }

  const printedAt = new Date();
  await markPrinted(id, printer.id, ctx, printedAt);
  return {
    transport: 'NETWORK',
    printedAt: printedAt.toISOString(),
    printer: { id: printer.id, name: printer.name },
  };
}

/**
 * GET /sales/invoices/:id/receipt.pdf. The PDF of a normal receipt (NS, NR) carries no COPY mark, so
 * downloading it IS handing over the original: it works once, and only for someone allowed to print.
 * Copy, training and proforma documents say what they are and can be downloaded again.
 */
export async function downloadPdf(
  id: string,
  format: 'A4' | 'MM80',
  ctx: PrintContext & { mayPrint: boolean },
): Promise<{ pdf: Buffer; filename: string }> {
  const { input } = await invoiceTemplate(id, { companyId: ctx.companyId, branchIds: [ctx.branchId] });
  const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id }, select: { invcNo: true } });
  // Render first: a failed render must not use up the original.
  const pdf = await renderInvoicePdf(input, format);
  if (input.label === 'NS' || input.label === 'NR') {
    if (!ctx.mayPrint) {
      throw new AppError(403, 'FORBIDDEN', 'Handing over the original receipt needs the permission to sell or print copies');
    }
    const claimed = await claimPrint(id, 'PDF', ctx);
    if (claimed.kind !== 'browser') {
      throw new AppError(409, 'ALREADY_PRINTED', 'The original receipt was already handed over; make a copy (CS/CR)');
    }
  }
  const suffix = format === 'MM80' ? '80mm' : 'A4';
  return { pdf, filename: `invoice-${input.label}-${invoice.invcNo}-${suffix}.pdf` };
}
