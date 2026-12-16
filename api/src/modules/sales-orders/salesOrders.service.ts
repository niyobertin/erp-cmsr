import type { Prisma } from '@prisma/client';
import {
  Decimal,
  type CreateSale,
  type InvoiceSalesOrderInput,
  type InvoicedSalesOrderDto,
  type ListSalesOrdersQuery,
  type SalesOrder,
  type SalesOrderDetailDto,
  type SalesOrderDto,
  type SalesOrderListDto,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import * as sales from '../sales/sales.service.js';

/**
 * Sales orders (CMSR-55). A sales order is a customer's order, not a fiscal document: it gets no VSDC
 * signature, no receipt number, and it does NOT reserve stock. Stock is checked and released only when the
 * order is invoiced, through the normal sale service (STEP 33), exactly like a till sale.
 */
export type OrderContext = { userId: string; companyId: string; branchId: string; ip?: string };

const orderInclude = {
  lines: { include: { item: { select: { itemCd: true, name: true } } }, orderBy: { lineNo: 'asc' as const } },
  customer: { select: { name: true, tin: true } },
  invoice: { select: { invcNo: true } },
} satisfies Prisma.SalesOrderInclude;
type OrderRecord = Prisma.SalesOrderGetPayload<{ include: typeof orderInclude }>;

/** Next soNo of the branch: created if missing, then locked FOR UPDATE, so numbers have no gaps. */
async function nextSoNo(tx: Prisma.TransactionClient, branchId: string): Promise<number> {
  await tx.$executeRaw`
    INSERT INTO "SalesOrderSequence" ("branchId", "lastNo") VALUES (${branchId}::uuid, 0)
    ON CONFLICT ("branchId") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ lastNo: number }[]>`
    SELECT "lastNo" FROM "SalesOrderSequence" WHERE "branchId" = ${branchId}::uuid FOR UPDATE`;
  const next = (row?.lastNo ?? 0) + 1;
  await tx.$executeRaw`UPDATE "SalesOrderSequence" SET "lastNo" = ${next} WHERE "branchId" = ${branchId}::uuid`;
  return next;
}

const lineTotal = (qty: Prisma.Decimal, unitPrice: Prisma.Decimal, discountRate: Prisma.Decimal) =>
  new Decimal(qty.toString())
    .times(unitPrice.toString())
    .times(new Decimal(100).minus(discountRate.toString()))
    .dividedBy(100);

async function toDto(order: OrderRecord): Promise<SalesOrderDetailDto> {
  const creator = await prisma.user.findUnique({
    where: { id: order.createdById },
    select: { username: true, fullName: true },
  });
  const estimated = order.lines.reduce(
    (sum, line) => sum.plus(lineTotal(line.qty, line.unitPrice, line.discountRate)),
    new Decimal(0),
  );
  return {
    id: order.id,
    soNo: order.soNo,
    branchId: order.branchId,
    customerId: order.customerId,
    customerName: order.customer.name,
    customerTin: order.customer.tin,
    status: order.status,
    notes: order.notes,
    invoiceId: order.invoiceId,
    invoiceNo: order.invoice?.invcNo ?? null,
    lineCount: order.lines.length,
    estimatedTotal: estimated.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
    confirmedAt: order.confirmedAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    createdBy: creator?.fullName || creator?.username || '',
    lines: order.lines.map((line) => ({
      lineNo: line.lineNo,
      itemId: line.itemId,
      itemCd: line.item.itemCd,
      itemName: line.item.name,
      qty: line.qty.toFixed(3),
      unitPrice: line.unitPrice.toFixed(2),
      discountRate: line.discountRate.toFixed(2),
    })),
  };
}

async function findOrder(
  tx: Prisma.TransactionClient | typeof prisma,
  id: string,
  ctx: Pick<OrderContext, 'companyId' | 'branchId'>,
): Promise<OrderRecord> {
  // Another company's or branch's order answers 404, like one that does not exist.
  const order = await tx.salesOrder.findFirst({
    where: { id, companyId: ctx.companyId, branchId: ctx.branchId },
    include: orderInclude,
  });
  if (!order) throw new AppError(404, 'SALES_ORDER_NOT_FOUND', 'Sales order not found');
  return order;
}

/**
 * Validates and prices the order lines with the sale pricing rules (active items, price override and
 * discount limits, price group of the customer) without checking or reserving stock.
 */
async function priceLines(input: SalesOrder, ctx: OrderContext, canOverridePrice: boolean) {
  const customer = await prisma.customer.findFirst({
    where: { id: input.customerId, companyId: ctx.companyId },
    select: { id: true, active: true },
  });
  if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found', { field: 'customerId' });
  if (!customer.active) {
    throw new AppError(422, 'CUSTOMER_INACTIVE', 'This customer is deactivated', { field: 'customerId' });
  }
  const saleInput: CreateSale = {
    customerId: input.customerId,
    lines: input.lines,
    payments: [],
  } as CreateSale;
  const quote = await sales.quote(
    saleInput,
    { ...ctx, deviceId: '', canOverridePrice },
    { requirePayment: false },
  );
  return quote.lines;
}

async function persistLines(
  tx: Prisma.TransactionClient,
  orderId: string,
  priced: Awaited<ReturnType<typeof priceLines>>,
) {
  await tx.salesOrderLine.deleteMany({ where: { orderId } });
  await tx.salesOrderLine.createMany({
    data: priced.map((line, index) => ({
      orderId,
      lineNo: index + 1,
      itemId: line.itemId,
      qty: line.qty,
      unitPrice: line.unitPrice,
      discountRate: line.discountRate,
    })),
  });
}

export async function createOrder(
  input: SalesOrder,
  ctx: OrderContext,
  canOverridePrice: boolean,
): Promise<SalesOrderDetailDto> {
  const priced = await priceLines(input, ctx, canOverridePrice);
  const id = await prisma.$transaction(async (tx) => {
    const created = await tx.salesOrder.create({
      data: {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        soNo: await nextSoNo(tx, ctx.branchId),
        customerId: input.customerId,
        notes: input.notes ?? null,
        createdById: ctx.userId,
      },
    });
    await persistLines(tx, created.id, priced);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'SalesOrder',
      entityId: created.id,
      after: { soNo: created.soNo, customerId: created.customerId, lines: priced.length },
      ip: ctx.ip,
    });
    return created.id;
  });
  return toDto(await findOrder(prisma, id, ctx));
}

export async function updateOrder(
  id: string,
  input: SalesOrder,
  ctx: OrderContext,
  canOverridePrice: boolean,
): Promise<SalesOrderDetailDto> {
  const priced = await priceLines(input, ctx, canOverridePrice);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "SalesOrder" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const before = await findOrder(tx, id, ctx);
    if (before.status !== 'DRAFT') {
      throw new AppError(409, 'SALES_ORDER_LOCKED', 'Only a draft order can be edited. Cancel it and create a new one.');
    }
    await tx.salesOrder.update({
      where: { id },
      data: { customerId: input.customerId, notes: input.notes ?? null },
    });
    await persistLines(tx, id, priced);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'SalesOrder',
      entityId: id,
      before: { customerId: before.customerId, lines: before.lines.length },
      after: { customerId: input.customerId, lines: priced.length },
      ip: ctx.ip,
    });
  });
  return toDto(await findOrder(prisma, id, ctx));
}

async function transition(
  id: string,
  ctx: OrderContext,
  from: ('DRAFT' | 'CONFIRMED')[],
  to: 'CONFIRMED' | 'CANCELLED',
  conflict: { code: string; message: string },
): Promise<SalesOrderDetailDto> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "SalesOrder" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const order = await findOrder(tx, id, ctx);
    if (!from.includes(order.status as 'DRAFT' | 'CONFIRMED')) {
      throw new AppError(409, conflict.code, conflict.message);
    }
    await tx.salesOrder.update({
      where: { id },
      data: { status: to, ...(to === 'CONFIRMED' ? { confirmedAt: new Date() } : {}) },
    });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: to === 'CANCELLED' ? 'CANCEL' : 'UPDATE',
      entity: 'SalesOrder',
      entityId: id,
      before: { status: order.status },
      after: { status: to },
      ip: ctx.ip,
    });
  });
  return toDto(await findOrder(prisma, id, ctx));
}

export const confirmOrder = (id: string, ctx: OrderContext) =>
  transition(id, ctx, ['DRAFT'], 'CONFIRMED', {
    code: 'SALES_ORDER_NOT_DRAFT',
    message: 'Only a draft order can be confirmed',
  });

export const cancelOrder = (id: string, ctx: OrderContext) =>
  transition(id, ctx, ['DRAFT', 'CONFIRMED'], 'CANCELLED', {
    code: 'SALES_ORDER_NOT_CANCELLABLE',
    message: 'An invoiced or cancelled order cannot be cancelled',
  });

export async function getOrder(id: string, ctx: Pick<OrderContext, 'companyId' | 'branchId'>) {
  return toDto(await findOrder(prisma, id, ctx));
}

export async function listOrders(
  query: ListSalesOrdersQuery,
  ctx: Pick<OrderContext, 'companyId' | 'branchId'>,
): Promise<SalesOrderListDto> {
  const pageSize = Math.min(query.pageSize, 100);
  const where: Prisma.SalesOrderWhereInput = {
    companyId: ctx.companyId,
    branchId: ctx.branchId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
  };
  if (query.q) {
    const q = query.q.trim();
    const number = Number(q);
    const alternatives: Prisma.SalesOrderWhereInput[] = [
      { customer: { name: { contains: q, mode: 'insensitive' } } },
      { customer: { tin: { contains: q } } },
    ];
    if (q !== '' && Number.isInteger(number)) alternatives.push({ soNo: number });
    where.OR = alternatives;
  }
  const [rows, total] = await Promise.all([
    prisma.salesOrder.findMany({
      where,
      orderBy: { soNo: 'desc' },
      skip: (query.page - 1) * pageSize,
      take: pageSize,
      include: orderInclude,
    }),
    prisma.salesOrder.count({ where }),
  ]);
  const data: SalesOrderDto[] = [];
  for (const row of rows) {
    const { lines: _lines, ...summary } = await toDto(row);
    data.push(summary);
  }
  return { data, page: query.page, pageSize, total };
}

/**
 * Turns a CONFIRMED order into a normal sale (NS) through the sale service. The agreed prices are honoured
 * (the order was authorised when it was written), the order is locked and marked INVOICED inside the sale's
 * first transaction, and goes back to CONFIRMED if the VSDC refuses to sign the invoice.
 */
export async function invoiceOrder(
  id: string,
  input: InvoiceSalesOrderInput,
  ctx: sales.SaleContext,
  idempotencyKey: string,
): Promise<InvoicedSalesOrderDto> {
  const order = await findOrder(prisma, id, ctx);
  if (order.status !== 'CONFIRMED') {
    throw new AppError(
      409,
      'SALES_ORDER_NOT_CONFIRMED',
      order.status === 'INVOICED' ? 'This order is already invoiced' : 'Confirm the order before invoicing it',
    );
  }
  const saleInput: CreateSale = {
    customerId: order.customerId,
    custMobile: input.custMobile,
    purchaseCode: input.purchaseCode,
    warehouseId: input.warehouseId,
    remark: input.remark ?? (order.notes ?? undefined),
    lines: order.lines.map((line) => ({
      itemId: line.itemId,
      qty: line.qty.toFixed(3),
      unitPrice: line.unitPrice.toFixed(2),
      discountRate: Number(line.discountRate.toString()),
    })),
    payments: input.payments,
    overrideToken: input.overrideToken,
  } as CreateSale;
  const created = await sales.createSaleFromOrder(
    saleInput,
    { ...ctx, canOverridePrice: true },
    idempotencyKey,
    id,
  );
  return { order: await toDto(await findOrder(prisma, id, ctx)), invoice: created.invoice };
}
