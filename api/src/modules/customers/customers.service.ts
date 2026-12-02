import { Prisma, type Customer } from '@prisma/client';
import type { CreateCustomer, CustomerDto, CustomerListDto, CustomerSyncStatus, ListCustomersQuery, UpdateCustomer } from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { companyFilter, requireCompany } from '../../lib/tenant.js';
import { nextCustomerNo } from './customerNo.service.js';
import { enqueueCustomerBackup } from './customers.sync.js';
import { lookupTaxpayer, type TaxpayerContext } from './taxpayers.service.js';

type Tx = Prisma.TransactionClient;
export type CustomerContext = TaxpayerContext;

export function toDto(customer: Customer): CustomerDto {
  return {
    id: customer.id,
    custNo: customer.custNo,
    tin: customer.tin,
    name: customer.name,
    mobile: customer.mobile,
    email: customer.email,
    address: customer.address,
    isBusiness: customer.isBusiness,
    priceGroup: customer.priceGroup,
    creditLimit: customer.creditLimit.toFixed(2),
    paymentTermDays: customer.paymentTermDays,
    active: customer.active,
    syncStatus: customer.syncStatus as CustomerSyncStatus | null,
    syncError: customer.syncError,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
  };
}

/** Audit snapshot: the business fields only. */
function snapshot(customer: Customer) {
  const { createdAt: _c, updatedAt: _u, syncError: _e, ...rest } = customer;
  return { ...rest, creditLimit: customer.creditLimit.toFixed(2) };
}

function customerData(input: CreateCustomer | UpdateCustomer) {
  return {
    tin: input.tin ?? null,
    name: input.name,
    mobile: input.mobile ?? null,
    email: input.email ?? null,
    address: input.address ?? null,
    isBusiness: input.isBusiness,
    priceGroup: input.priceGroup ?? null,
    creditLimit: new Prisma.Decimal(input.creditLimit),
    paymentTermDays: input.paymentTermDays,
  };
}

const tinTaken = (tin: string) =>
  new AppError(409, 'CUSTOMER_TIN_TAKEN', `Another customer already has the TIN ${tin}`, { field: 'tin' });

async function assertTinFree(tx: Tx, companyId: string, tin: string | null, exceptId?: string) {
  if (!tin) return;
  const other = await tx.customer.findFirst({ where: { companyId, tin, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (other) throw tinTaken(tin);
}

/** A parallel create with the same TIN loses the race on the partial unique index. */
function uniqueViolation(error: unknown, tin: string | null): unknown {
  if (tin && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return tinTaken(tin);
  return error;
}

/** syncStatus after a change: PENDING while a message is queued (or waits for a device), null without TIN. */
function syncStateAfter(tin: string | null, queued: number): { syncStatus: 'PENDING' | null; syncError: null } {
  return { syncStatus: tin || queued > 0 ? 'PENDING' : null, syncError: null };
}

/**
 * GET /customers?q=&isBusiness=&active=&page=: q matches name, TIN, mobile or custNo. Active customers
 * first, then by name.
 */
export async function listCustomers(query: ListCustomersQuery, ctx: CustomerContext): Promise<CustomerListDto> {
  const text = query.q;
  const where: Prisma.CustomerWhereInput = {
    companyId: companyFilter(ctx),
    ...(text
      ? {
          OR: [
            { name: { contains: text, mode: 'insensitive' as const } },
            { tin: { startsWith: text } },
            { mobile: { startsWith: text } },
            { custNo: { startsWith: text } },
          ],
        }
      : {}),
    ...(query.isBusiness !== undefined ? { isBusiness: query.isBusiness } : {}),
    ...(query.active !== undefined ? { active: query.active } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: [{ active: 'desc' }, { name: 'asc' }, { custNo: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { data: rows.map(toDto), page: query.page, pageSize: query.pageSize, total };
}

export async function findCustomer(db: Pick<Tx, 'customer'>, id: string, ctx: { companyId: string | null }): Promise<Customer> {
  const customer = await db.customer.findFirst({ where: { id, companyId: companyFilter(ctx) } });
  if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  return customer;
}

export async function getCustomer(id: string, ctx: CustomerContext): Promise<CustomerDto> {
  return toDto(await findCustomer(prisma, id, ctx));
}

/**
 * POST /customers. A TIN is checked with RRA first (no DB transaction open): unknown → 404
 * TAXPAYER_NOT_FOUND, discarded → 422 TAXPAYER_DISCARDED. Then, in one transaction: custNo, insert,
 * backup message, audit.
 */
export async function createCustomer(input: CreateCustomer, ctx: CustomerContext): Promise<CustomerDto> {
  const companyId = requireCompany(ctx);
  const tin = input.tin ?? null;
  if (tin) {
    await assertTinFree(prisma, companyId, tin);
    await lookupTaxpayer(tin, ctx);
  }
  try {
    return await prisma.$transaction(async (tx) => {
      await assertTinFree(tx, companyId, tin);
      const custNo = await nextCustomerNo(tx, companyId);
      const created = await tx.customer.create({ data: { companyId, custNo, ...customerData(input), syncStatus: tin ? 'PENDING' : null } });
      await enqueueCustomerBackup(tx, created, ctx.userId);
      await auditService.record(tx, { userId: ctx.userId, action: 'CREATE', entity: 'Customer', entityId: created.id, after: snapshot(created), ip: ctx.ip });
      return toDto(created);
    });
  } catch (error) {
    throw uniqueViolation(error, tin);
  }
}

/**
 * PUT /customers/:id: the full customer. custNo never changes (another value answers 409
 * CUSTOMER_NO_READ_ONLY). A new or changed TIN is checked with RRA first. Every change is queued for
 * RRA in the same transaction.
 */
export async function updateCustomer(id: string, input: UpdateCustomer, ctx: CustomerContext): Promise<CustomerDto> {
  const companyId = requireCompany(ctx);
  const current = await findCustomer(prisma, id, ctx);
  if (input.custNo !== undefined && input.custNo !== current.custNo) {
    throw new AppError(409, 'CUSTOMER_NO_READ_ONLY', 'The customer number is generated once and never changes', { field: 'custNo' });
  }
  const tin = input.tin ?? null;
  if (tin && tin !== current.tin) {
    await assertTinFree(prisma, companyId, tin, id);
    await lookupTaxpayer(tin, ctx);
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const before = await tx.customer.findFirstOrThrow({ where: { id, companyId } });
      await assertTinFree(tx, companyId, tin, id);
      const draft = { ...before, ...customerData(input) };
      const queued = await enqueueCustomerBackup(tx, draft, ctx.userId, before.tin && before.tin !== tin ? before.tin : null);
      const updated = await tx.customer.update({ where: { id }, data: { ...customerData(input), ...syncStateAfter(tin, queued) } });
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'UPDATE',
        entity: 'Customer',
        entityId: id,
        before: snapshot(before),
        after: snapshot(updated),
        ip: ctx.ip,
      });
      return toDto(updated);
    });
  } catch (error) {
    throw uniqueViolation(error, tin);
  }
}

/** PATCH /customers/:id/active: customers are deactivated (useYn N), never deleted. Queued for RRA. */
export async function setCustomerActive(id: string, active: boolean, ctx: CustomerContext): Promise<CustomerDto> {
  const companyId = requireCompany(ctx);
  return prisma.$transaction(async (tx) => {
    const before = await tx.customer.findFirst({ where: { id, companyId } });
    if (!before) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    if (before.active === active) return toDto(before);
    const queued = await enqueueCustomerBackup(tx, { ...before, active }, ctx.userId);
    const updated = await tx.customer.update({ where: { id }, data: { active, ...syncStateAfter(before.tin, queued) } });
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'UPDATE',
      entity: 'Customer',
      entityId: id,
      before: { active: before.active },
      after: { active },
      reason: active ? 'Reactivated' : 'Deactivated',
      ip: ctx.ip,
    });
    return toDto(updated);
  });
}
