import { accountingHook } from '../accounting/accounting.hooks.js';
import { Prisma } from '@prisma/client';
import type {
  CashMovementDto,
  CashMovementListDto,
  CashPaymentTotalDto,
  CashShiftDto,
  CashShiftListDto,
  CashShiftTotalsDto,
  CloseCashShift,
  CreateCashMovement,
  ListCashMovementsQuery,
  ListCashShiftsQuery,
  OpenCashShift,
} from '@cmsr/shared';
import { Decimal } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { requireCompany, type TenantContext } from '../../lib/tenant.js';

type Tx = Prisma.TransactionClient;

export type CashContext = TenantContext & { branchId: string; deviceId?: string };

const d2 = (value: Decimal) => value.toDecimalPlaces(2).toFixed(2);
const ZERO = new Decimal(0);

type ShiftRow = Prisma.CashShiftGetPayload<Record<string, never>>;

function snapshot(shift: ShiftRow) {
  return {
    branchId: shift.branchId,
    deviceId: shift.deviceId,
    status: shift.status,
    openingFloat: shift.openingFloat.toString(),
    countedCash: shift.countedCash?.toString() ?? null,
    expectedCash: shift.expectedCash?.toString() ?? null,
    variance: shift.variance?.toString() ?? null,
    openedAt: shift.openedAt.toISOString(),
    closedAt: shift.closedAt?.toISOString() ?? null,
    closingNote: shift.closingNote,
  };
}

/** Payment method names from RRA code class 07; the code itself when the list has not synced yet. */
async function paymentNames(db: Pick<Tx, 'code'>): Promise<Map<string, string>> {
  const codes = await db.code.findMany({ where: { cls: '07' }, select: { cd: true, name: true } });
  return new Map(codes.map((code) => [code.cd, code.name]));
}

/**
 * Reads the shift's approved normal invoices and manual movements. Copy receipts, training and proforma
 * documents never count: they move no money. Cash refunds are paid out, so they reduce the drawer.
 */
export async function computeTotals(db: Tx | typeof prisma, shift: ShiftRow): Promise<CashShiftTotalsDto> {
  const [invoices, movements, names] = await Promise.all([
    db.salesInvoice.findMany({
      where: { shiftId: shift.id, status: 'APPROVED', salesType: 'NORMAL' },
      select: {
        receiptType: true,
        totAmt: true,
        payments: { select: { methodCd: true, amount: true } },
      },
    }),
    db.cashMovement.findMany({ where: { shiftId: shift.id }, select: { type: true, amount: true } }),
    paymentNames(db),
  ]);

  const perMethod = new Map<string, { sales: Decimal; refunds: Decimal }>();
  let cashSales = ZERO;
  let cashRefunds = ZERO;
  let saleTotal = ZERO;
  let refundTotal = ZERO;
  let saleCount = 0;
  let refundCount = 0;

  for (const invoice of invoices) {
    const isRefund = invoice.receiptType === 'REFUND';
    if (isRefund) {
      refundCount += 1;
      refundTotal = refundTotal.plus(invoice.totAmt.toString());
    } else {
      saleCount += 1;
      saleTotal = saleTotal.plus(invoice.totAmt.toString());
    }
    for (const payment of invoice.payments) {
      const line = perMethod.get(payment.methodCd) ?? { sales: ZERO, refunds: ZERO };
      if (isRefund) line.refunds = line.refunds.plus(payment.amount.toString());
      else line.sales = line.sales.plus(payment.amount.toString());
      perMethod.set(payment.methodCd, line);
      if (payment.methodCd === '01') {
        if (isRefund) cashRefunds = cashRefunds.plus(payment.amount.toString());
        else cashSales = cashSales.plus(payment.amount.toString());
      }
    }
  }

  let cashIn = ZERO;
  let cashOut = ZERO;
  for (const movement of movements) {
    if (movement.type === 'IN') cashIn = cashIn.plus(movement.amount.toString());
    else cashOut = cashOut.plus(movement.amount.toString());
  }

  const expectedCash = new Decimal(shift.openingFloat.toString())
    .plus(cashSales)
    .minus(cashRefunds)
    .plus(cashIn)
    .minus(cashOut);
  const countedCash = shift.countedCash;
  const variance = countedCash === null ? null : new Decimal(countedCash.toString()).minus(expectedCash);

  const payments: CashPaymentTotalDto[] = [...perMethod.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([methodCd, totals]) => ({
      methodCd,
      methodName: names.get(methodCd) ?? methodCd,
      sales: d2(totals.sales),
      refunds: d2(totals.refunds),
      net: d2(totals.sales.minus(totals.refunds)),
    }));

  return {
    openingFloat: d2(new Decimal(shift.openingFloat.toString())),
    cashSales: d2(cashSales),
    cashRefunds: d2(cashRefunds),
    cashIn: d2(cashIn),
    cashOut: d2(cashOut),
    expectedCash: d2(expectedCash),
    countedCash: countedCash === null ? null : d2(new Decimal(countedCash.toString())),
    variance: variance === null ? null : d2(variance),
    saleCount,
    refundCount,
    saleTotal: d2(saleTotal),
    refundTotal: d2(refundTotal),
    payments,
  };
}

async function toDto(db: Tx | typeof prisma, shift: ShiftRow): Promise<CashShiftDto> {
  const [totals, openedBy, closedBy] = await Promise.all([
    computeTotals(db, shift),
    db.user.findUnique({ where: { id: shift.openedById }, select: { fullName: true } }),
    shift.closedById
      ? db.user.findUnique({ where: { id: shift.closedById }, select: { fullName: true } })
      : Promise.resolve(null),
  ]);
  return {
    id: shift.id,
    companyId: shift.companyId,
    branchId: shift.branchId,
    deviceId: shift.deviceId,
    status: shift.status,
    openedById: shift.openedById,
    openedByName: openedBy?.fullName ?? null,
    closedById: shift.closedById,
    closedByName: closedBy?.fullName ?? null,
    openedAt: shift.openedAt.toISOString(),
    closedAt: shift.closedAt?.toISOString() ?? null,
    closingNote: shift.closingNote,
    totals,
  };
}

async function findShift(db: Tx | typeof prisma, id: string, ctx: CashContext): Promise<ShiftRow> {
  const shift = await db.cashShift.findFirst({
    where: { id, companyId: requireCompany(ctx), branchId: ctx.branchId },
  });
  if (!shift) throw new AppError(404, 'SHIFT_NOT_FOUND', 'Cash shift not found');
  return shift;
}

async function openShiftForDevice(
  db: Tx | typeof prisma,
  ctx: CashContext,
): Promise<ShiftRow | null> {
  if (!ctx.deviceId) return null;
  return db.cashShift.findFirst({
    where: {
      companyId: requireCompany(ctx),
      branchId: ctx.branchId,
      deviceId: ctx.deviceId,
      status: 'OPEN',
    },
    orderBy: { openedAt: 'desc' },
  });
}

/** POST /cash/shifts */
export async function open(input: OpenCashShift, ctx: CashContext): Promise<CashShiftDto> {
  const companyId = requireCompany(ctx);
  const deviceId = ctx.deviceId;
  if (!deviceId) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Device not initialized — complete the first-run wizard');
  return prisma.$transaction(async (tx) => {
    // Lock the device row so two tills (or double-clicks) cannot open two shifts on it.
    await tx.$queryRaw`SELECT "id" FROM "Device" WHERE "id" = ${deviceId}::uuid FOR UPDATE`;
    const device = await tx.device.findFirst({
      where: { id: deviceId, branchId: ctx.branchId, active: true, branch: { companyId } },
      select: { id: true },
    });
    if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found for this branch');
    const existing = await openShiftForDevice(tx, { ...ctx, deviceId });
    if (existing) {
      throw new AppError(409, 'SHIFT_ALREADY_OPEN', 'A cash shift is already open on this device', {
        shiftId: existing.id,
      });
    }
    const created = await tx.cashShift.create({
      data: {
        companyId,
        branchId: ctx.branchId,
        deviceId,
        openedById: ctx.userId,
        openingFloat: d2(new Decimal(input.openingFloat)),
        closingNote: input.note ?? null,
      },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'CashShift',
      entityId: created.id,
      after: snapshot(created),
      ip: ctx.ip,
    });
    return toDto(tx, created);
  });
}

/** GET /cash/shifts/current — the open shift of the branch (the most recent one on a multi-till branch). */
export async function current(ctx: CashContext): Promise<CashShiftDto | null> {
  const shift = ctx.deviceId
    ? await openShiftForDevice(prisma, ctx)
    : await prisma.cashShift.findFirst({
        where: { companyId: requireCompany(ctx), branchId: ctx.branchId, status: 'OPEN' },
        orderBy: { openedAt: 'desc' },
      });
  return shift ? toDto(prisma, shift) : null;
}

/** GET /cash/shifts */
export async function list(query: ListCashShiftsQuery, ctx: CashContext): Promise<CashShiftListDto> {
  const where: Prisma.CashShiftWhereInput = {
    companyId: requireCompany(ctx),
    branchId: ctx.branchId,
    ...(query.status ? { status: query.status } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.cashShift.count({ where }),
    prisma.cashShift.findMany({
      where,
      orderBy: { openedAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return {
    data: await Promise.all(rows.map((row) => toDto(prisma, row))),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

/** GET /cash/shifts/:id */
export async function get(id: string, ctx: CashContext): Promise<CashShiftDto> {
  return toDto(prisma, await findShift(prisma, id, ctx));
}

/**
 * POST /cash/shifts/:id/close. The expected cash is computed from the invoices and movements of the
 * shift, never from a client value. A shift with a receipt still waiting for the VSDC cannot close:
 * that cash has not been reconciled yet.
 */
export async function close(id: string, input: CloseCashShift, ctx: CashContext): Promise<CashShiftDto> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "CashShift" WHERE "id" = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) throw new AppError(404, 'SHIFT_NOT_FOUND', 'Cash shift not found');
    const shift = await findShift(tx, id, ctx);
    if (shift.status === 'CLOSED') {
      throw new AppError(409, 'SHIFT_ALREADY_CLOSED', 'This cash shift is already closed');
    }
    const pending = await tx.salesInvoice.count({
      where: { shiftId: shift.id, status: 'PENDING_SIGNATURE' },
    });
    if (pending > 0) {
      throw new AppError(
        409,
        'SHIFT_HAS_PENDING_RECEIPTS',
        `${pending} receipt(s) are still waiting for the VSDC. Reconcile them before closing the shift.`,
        { pending },
      );
    }
    const totals = await computeTotals(tx, shift);
    const expected = new Decimal(totals.expectedCash);
    const counted = new Decimal(input.countedCash);
    const variance = counted.minus(expected);
    const closed = await tx.cashShift.update({
      where: { id: shift.id },
      data: {
        status: 'CLOSED',
        closedAt: new Date(),
        closedById: ctx.userId,
        countedCash: d2(counted),
        expectedCash: d2(expected),
        variance: d2(variance),
        closingNote: input.note ?? null,
      },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'CashShift',
      entityId: closed.id,
      before: snapshot(shift),
      after: { ...snapshot(closed), variance: d2(variance) },
      ip: ctx.ip,
    });
    return toDto(tx, closed);
  });
}

async function movementDto(db: Tx | typeof prisma, movement: Prisma.CashMovementGetPayload<Record<string, never>>): Promise<CashMovementDto> {
  const user = await db.user.findUnique({ where: { id: movement.createdById }, select: { fullName: true } });
  return {
    id: movement.id,
    shiftId: movement.shiftId,
    type: movement.type,
    amount: d2(new Decimal(movement.amount.toString())),
    reason: movement.reason,
    reference: movement.reference,
    occurredAt: movement.occurredAt.toISOString(),
    createdById: movement.createdById,
    createdByName: user?.fullName ?? null,
  };
}

/**
 * POST /cash/movements. An OUT may not take more cash than the drawer holds according to the shift
 * (opening float + cash sales − cash refunds + cash in − cash out).
 */
export async function createMovement(input: CreateCashMovement, ctx: CashContext): Promise<CashMovementDto> {
  const companyId = requireCompany(ctx);
  if (!ctx.deviceId) throw new AppError(423, 'DEVICE_NOT_INITIALIZED', 'Device not initialized — complete the first-run wizard');
  return prisma.$transaction(async (tx) => {
    const shift = await openShiftForDevice(tx, ctx);
    if (!shift) {
      throw new AppError(409, 'SHIFT_NOT_OPEN', 'Open a cash shift before recording a cash movement');
    }
    // Serialise movements of the same shift so two withdrawals cannot both pass the drawer check.
    await tx.$queryRaw`SELECT "id" FROM "CashShift" WHERE "id" = ${shift.id}::uuid FOR UPDATE`;
    const amount = new Decimal(input.amount);
    if (input.type === 'OUT') {
      const totals = await computeTotals(tx, shift);
      const available = new Decimal(totals.expectedCash);
      if (amount.greaterThan(available)) {
        throw new AppError(
          422,
          'INSUFFICIENT_CASH',
          `The drawer holds ${d2(available)} RWF; cannot take out ${d2(amount)} RWF`,
          { available: d2(available), field: 'amount' },
        );
      }
    }
    const created = await tx.cashMovement.create({
      data: {
        companyId,
        branchId: ctx.branchId,
        shiftId: shift.id,
        deviceId: shift.deviceId,
        type: input.type,
        amount: d2(amount),
        reason: input.reason,
        reference: input.reference ?? null,
        createdById: ctx.userId,
      },
    });
    await accountingHook.postCashMovement(tx, created.id);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'CashMovement',
      entityId: created.id,
      after: {
        shiftId: created.shiftId,
        type: created.type,
        amount: created.amount.toString(),
        reason: created.reason,
        reference: created.reference,
      },
      ip: ctx.ip,
    });
    return movementDto(tx, created);
  });
}

/** GET /cash/movements */
export async function listMovements(query: ListCashMovementsQuery, ctx: CashContext): Promise<CashMovementListDto> {
  const where: Prisma.CashMovementWhereInput = {
    companyId: requireCompany(ctx),
    branchId: ctx.branchId,
    ...(query.shiftId ? { shiftId: query.shiftId } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.cashMovement.count({ where }),
    prisma.cashMovement.findMany({
      where,
      orderBy: { occurredAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return {
    data: await Promise.all(rows.map((row) => movementDto(prisma, row))),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}
