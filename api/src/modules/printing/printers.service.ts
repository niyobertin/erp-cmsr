/**
 * Receipt printers of a branch (CMSR-61). Printers are branch data (branchScope sets ctx.branchId) and
 * are deactivated, never deleted, so a printed receipt can always name the printer that printed it.
 * One active default per branch: setting a default clears the previous one in the same transaction.
 */
import { Prisma, type Printer } from '@prisma/client';
import type { CreatePrinter, PrinterDto, PrinterWidth, SetPrinterActiveInput, UpdatePrinterInput } from '@cmsr/shared';
import { toEscPos } from '@cmsr/receipt-renderer';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { sendToPrinter } from '../../lib/printer/networkPrinter.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, type TenantContext } from '../../lib/tenant.js';

type Tx = Prisma.TransactionClient;
export type PrinterContext = TenantContext & { branchId: string };

const dto = (row: Printer): PrinterDto => ({
  id: row.id,
  branchId: row.branchId,
  name: row.name,
  host: row.host,
  port: row.port,
  width: row.width as PrinterWidth,
  isDefault: row.isDefault,
  active: row.active,
  createdAt: row.createdAt.toISOString(),
});

const snapshot = (row: Printer) => ({
  name: row.name,
  host: row.host,
  port: row.port,
  width: row.width,
  isDefault: row.isDefault,
  active: row.active,
});

function nameTaken(error: unknown): unknown {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return new AppError(409, 'PRINTER_NAME_TAKEN', 'Another printer at this branch already has this name', { field: 'name' });
  }
  return error;
}

async function load(tx: Tx, id: string, ctx: PrinterContext): Promise<Printer> {
  const printer = await tx.printer.findFirst({
    where: { id, companyId: requireCompany(ctx), branchId: ctx.branchId },
  });
  if (!printer) throw new AppError(404, 'PRINTER_NOT_FOUND', 'Printer not found');
  return printer;
}

/** The branch printers, the default first. Inactive ones with includeInactive (settings screen). */
export async function listPrinters(ctx: PrinterContext, options: { includeInactive?: boolean } = {}): Promise<PrinterDto[]> {
  const rows = await prisma.printer.findMany({
    where: { companyId: requireCompany(ctx), branchId: ctx.branchId, ...(options.includeInactive ? {} : { active: true }) },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
  });
  return rows.map(dto);
}

export async function createPrinter(input: CreatePrinter, ctx: PrinterContext): Promise<PrinterDto> {
  const companyId = requireCompany(ctx);
  try {
    return await prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.printer.updateMany({ where: { companyId, branchId: ctx.branchId, isDefault: true }, data: { isDefault: false } });
      }
      const row = await tx.printer.create({
        data: {
          companyId,
          branchId: ctx.branchId,
          name: input.name,
          host: input.host,
          port: input.port,
          width: input.width,
          isDefault: input.isDefault,
        },
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'Printer',
        entityId: row.id,
        after: snapshot(row),
        ip: ctx.ip,
      });
      return dto(row);
    });
  } catch (error) {
    throw nameTaken(error);
  }
}

export async function updatePrinter(id: string, input: UpdatePrinterInput, ctx: PrinterContext): Promise<PrinterDto> {
  const companyId = requireCompany(ctx);
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await load(tx, id, ctx);
      // Deactivating or making a printer default must keep "one active default per branch".
      const becomesDefault = input.isDefault ?? before.isDefault;
      const staysActive = input.active ?? before.active;
      if (input.isDefault === true || (input.active === true && before.isDefault)) {
        await tx.printer.updateMany({
          where: { companyId, branchId: ctx.branchId, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }
      const row = await tx.printer.update({
        where: { id },
        data: { ...input, ...(becomesDefault && !staysActive ? { isDefault: false } : {}) },
      });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Printer',
        entityId: row.id,
        before: snapshot(before),
        after: snapshot(row),
        ip: ctx.ip,
      });
      return dto(row);
    });
  } catch (error) {
    throw nameTaken(error);
  }
}

export async function setPrinterActive(id: string, input: SetPrinterActiveInput, ctx: PrinterContext): Promise<PrinterDto> {
  return updatePrinter(id, { active: input.active, ...(input.active ? {} : { isDefault: false }) }, ctx);
}

/** The printer the sale is printed on: an explicit printer, else the branch default (null when none). */
export async function defaultPrinter(ctx: PrinterContext): Promise<Printer | null> {
  return prisma.printer.findFirst({
    where: { companyId: requireCompany(ctx), branchId: ctx.branchId, active: true, isDefault: true },
  });
}

const kigaliNow = () =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date());

/** Sends a short test slip; used by Settings › Printers to check the address before a sale. */
export async function testPrinter(id: string, ctx: PrinterContext, timeoutMs: number): Promise<{ sent: true; bytes: number }> {
  const printer = await load(prisma, id, ctx);
  if (!printer.active) throw new AppError(409, 'PRINTER_INACTIVE', 'This printer is inactive');
  const company = await prisma.company.findUnique({ where: { id: printer.companyId }, select: { tradeName: true } });
  const width = printer.width === 58 ? 40 : 48;
  const text = [company?.tradeName ?? 'ERP-CMSR', 'PRINTER TEST', `Printer: ${printer.name}`, kigaliNow(), 'Printing works.'].join('\n');
  const bytes = toEscPos(text, { width });
  try {
    await sendToPrinter(bytes, { host: printer.host, port: printer.port, timeoutMs });
  } catch (error) {
    logger.warn({ err: error, printerId: id }, 'printer test failed');
    throw new AppError(502, 'PRINTER_UNREACHABLE', `The printer at ${printer.host}:${printer.port} did not accept the test slip`);
  }
  return { sent: true, bytes: bytes.length };
}
