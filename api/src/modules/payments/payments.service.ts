import { Prisma } from '@prisma/client';
import {
  CODE_CLASSES,
  Decimal,
  PERMISSIONS,
  toKigaliIsoDate,
  type CreatePayment,
  type ListPaymentsQuery,
  type OpenDocumentDto,
  type OpenDocumentsDto,
  type PartyPaymentDto,
  type PartyType,
  type PaymentAllocationDto,
  type PaymentListDto,
} from '@cmsr/shared';
import * as auditService from '../../lib/auditService.js';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import * as codes from '../rra/codes.service.js';
import { accountingHook } from '../sales/sales.service.js';
import { openInvoices } from '../sales/ar.service.js';

/**
 * Customer receipts and supplier payments (CMSR-70). A payment reduces exactly the documents it is allocated to
 * (credit invoices, credit purchases): an allocation can never exceed the document's open balance, and what is
 * not allocated stays as PartyCredit (customer credit / supplier advance). Everything happens in one transaction
 * with the documents locked, so two payments cannot both clear the same balance.
 * A customer receipt is NOT a fiscal document: no VSDC call and no fiscal counter.
 */
export type PaymentContext = {
  userId: string;
  companyId: string;
  branchId: string;
  held: ReadonlySet<string>;
  ip?: string;
};

type Tx = Prisma.TransactionClient;
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
const REQUIRED: Record<PartyType, string> = { CUSTOMER: PERMISSIONS.SALES_CREATE, SUPPLIER: PERMISSIONS.PURCHASES_MANAGE };

/** Start of a Kigali calendar day as a Date (Kigali is UTC+2, no daylight saving). */
const kigaliDayStart = (day: string) => new Date(`${day}T00:00:00+02:00`);

async function nextPaymentNo(tx: Tx, branchId: string): Promise<number> {
  await tx.$executeRaw`INSERT INTO "PartyPaymentSequence" ("branchId", "lastNo") VALUES (${branchId}::uuid, 0) ON CONFLICT ("branchId") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ lastNo: number }[]>`SELECT "lastNo" FROM "PartyPaymentSequence" WHERE "branchId" = ${branchId}::uuid FOR UPDATE`;
  const next = (row?.lastNo ?? 0) + 1;
  await tx.$executeRaw`UPDATE "PartyPaymentSequence" SET "lastNo" = ${next} WHERE "branchId" = ${branchId}::uuid`;
  return next;
}

async function partyName(db: Tx | typeof prisma, partyType: PartyType, partyId: string, companyId: string): Promise<string> {
  const party =
    partyType === 'CUSTOMER'
      ? await db.customer.findFirst({ where: { id: partyId, companyId }, select: { name: true } })
      : await db.supplier.findFirst({ where: { id: partyId, companyId }, select: { name: true } });
  if (!party) {
    throw new AppError(404, partyType === 'CUSTOMER' ? 'CUSTOMER_NOT_FOUND' : 'SUPPLIER_NOT_FOUND', `${partyType === 'CUSTOMER' ? 'Customer' : 'Supplier'} not found`, {
      field: 'partyId',
    });
  }
  return party.name;
}

type Doc = { id: string; reference: string; openBalance: Prisma.Decimal };

/** Locks the documents of the party and returns them with their open balances (404 when one is not theirs). */
async function lockDocuments(tx: Tx, partyType: PartyType, partyId: string, companyId: string, ids: string[]): Promise<Map<string, Doc>> {
  if (ids.length === 0) return new Map();
  const sorted = [...ids].sort();
  const table = partyType === 'CUSTOMER' ? Prisma.raw('"SalesInvoice"') : Prisma.raw('"Purchase"');
  await tx.$queryRaw`SELECT "id" FROM ${table} WHERE "id" = ANY(${sorted}::uuid[]) ORDER BY "id" FOR UPDATE`;
  const rows: Doc[] =
    partyType === 'CUSTOMER'
      ? (
          await tx.salesInvoice.findMany({
            where: { id: { in: ids }, companyId, customerId: partyId, salesType: 'NORMAL', receiptType: 'SALE', status: { in: ['APPROVED', 'REFUNDED'] } },
            select: { id: true, invcNo: true, openBalance: true },
          })
        ).map((row) => ({ id: row.id, reference: `NS ${row.invcNo}`, openBalance: row.openBalance }))
      : (
          await tx.purchase.findMany({
            where: { id: { in: ids }, companyId, supplierId: partyId, receiptTypeCd: 'P', status: 'APPROVED' },
            select: { id: true, purchaseNo: true, openBalance: true },
          })
        ).map((row) => ({ id: row.id, reference: `PO ${row.purchaseNo}`, openBalance: row.openBalance }));
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const id of ids) {
    if (!byId.has(id)) throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'A document of this payment was not found for this party', { documentId: id });
  }
  return byId;
}

export async function createPayment(input: CreatePayment, ctx: PaymentContext, idempotencyKey: string): Promise<PartyPaymentDto> {
  if (!ctx.held.has(REQUIRED[input.partyType])) {
    throw new AppError(403, 'PAYMENT_NOT_ALLOWED', `You are not allowed to record ${input.partyType === 'CUSTOMER' ? 'customer receipts' : 'supplier payments'}`);
  }
  const amount = new Decimal(input.amount);
  const id = await prisma.$transaction(async (tx) => {
    // Credit (02) is the sale being unpaid; it is never a way to pay.
    if (input.methodCd === '02') {
      throw new AppError(422, 'PAYMENT_METHOD_INVALID', 'Credit is not a way to pay. Choose cash, bank, mobile money or another method.', { field: 'methodCd' });
    }
    await codes.assertValid(CODE_CLASSES.PAYMENT_METHOD, input.methodCd, 'methodCd', tx);
    if (input.bankAccountId) {
      const bank = await tx.bankAccount.findFirst({ where: { id: input.bankAccountId, companyId: ctx.companyId, active: true }, select: { id: true } });
      if (!bank) throw new AppError(404, 'BANK_ACCOUNT_NOT_FOUND', 'Bank account not found or deactivated', { field: 'bankAccountId' });
    }
    await partyName(tx, input.partyType, input.partyId, ctx.companyId);

    const ids = input.allocations.map((allocation) => allocation.documentId);
    if (new Set(ids).size !== ids.length) {
      throw new AppError(422, 'ALLOCATION_DUPLICATE', 'A document is listed twice. Allocate each document once.', { field: 'allocations' });
    }
    const docs = await lockDocuments(tx, input.partyType, input.partyId, ctx.companyId, ids);
    let allocated = new Decimal(0);
    const allocations: PaymentAllocationDto[] = [];
    for (const allocation of input.allocations) {
      const doc = docs.get(allocation.documentId)!;
      const value = new Decimal(allocation.amount);
      if (value.greaterThan(doc.openBalance.toString())) {
        throw new AppError(422, 'ALLOCATION_EXCEEDS_BALANCE', `${doc.reference}: ${d2(value)} is more than the ${d2(doc.openBalance.toString())} still owed`, {
          documentId: doc.id,
          reference: doc.reference,
          openBalance: d2(doc.openBalance.toString()),
          allocation: d2(value),
        });
      }
      allocated = allocated.plus(value);
      allocations.push({ documentId: doc.id, reference: doc.reference, amount: d2(value) });
    }
    if (allocated.greaterThan(amount)) {
      throw new AppError(422, 'ALLOCATIONS_EXCEED_PAYMENT', `The allocations (${d2(allocated)}) are more than the payment (${d2(amount)})`, {
        allocated: d2(allocated),
        amount: d2(amount),
      });
    }
    const unallocated = amount.minus(allocated);

    const paidAt = input.paidAt ? (input.paidAt.length === 10 ? kigaliDayStart(input.paidAt) : new Date(input.paidAt)) : new Date();
    const payment = await tx.partyPayment.create({
      data: {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        paymentNo: await nextPaymentNo(tx, ctx.branchId),
        partyType: input.partyType,
        partyId: input.partyId,
        methodCd: input.methodCd,
        bankAccountId: input.bankAccountId ?? null,
        amount: d2(amount),
        allocations: allocations as unknown as Prisma.InputJsonValue,
        unallocated: d2(unallocated),
        paidAt,
        reference: input.reference ?? null,
        createdById: ctx.userId,
        idempotencyKey,
      },
    });

    for (const allocation of allocations) {
      const doc = docs.get(allocation.documentId)!;
      const next = new Decimal(doc.openBalance.toString()).minus(allocation.amount).toFixed(2);
      // openBalance is the one column of an approved invoice the lock trigger lets change (CMSR-55).
      if (input.partyType === 'CUSTOMER') await tx.salesInvoice.update({ where: { id: doc.id }, data: { openBalance: next } });
      else await tx.purchase.update({ where: { id: doc.id }, data: { openBalance: next } });
    }
    if (unallocated.greaterThan(0)) {
      await tx.partyCredit.upsert({
        where: { companyId_partyType_partyId: { companyId: ctx.companyId, partyType: input.partyType, partyId: input.partyId } },
        create: { companyId: ctx.companyId, partyType: input.partyType, partyId: input.partyId, balance: d2(unallocated) },
        update: { balance: { increment: d2(unallocated) } },
      });
    }
    await accountingHook.postPayment(tx, payment.id);
    await auditService.record(tx, {
      userId: ctx.userId,
      action: 'CREATE',
      entity: 'PartyPayment',
      entityId: payment.id,
      after: { paymentNo: payment.paymentNo, partyType: input.partyType, partyId: input.partyId, methodCd: input.methodCd, amount: d2(amount), allocated: d2(allocated), unallocated: d2(unallocated), allocations },
      ip: ctx.ip,
    });
    return payment.id;
  });
  return getPayment(id, ctx);
}

type PaymentRow = Prisma.PartyPaymentGetPayload<object>;

async function toDto(rows: PaymentRow[], companyId: string): Promise<PartyPaymentDto[]> {
  const customers = await prisma.customer.findMany({ where: { id: { in: rows.filter((r) => r.partyType === 'CUSTOMER').map((r) => r.partyId) }, companyId }, select: { id: true, name: true } });
  const suppliers = await prisma.supplier.findMany({ where: { id: { in: rows.filter((r) => r.partyType === 'SUPPLIER').map((r) => r.partyId) }, companyId }, select: { id: true, name: true } });
  const names = new Map([...customers, ...suppliers].map((party) => [party.id, party.name]));
  const banks = new Map((await prisma.bankAccount.findMany({ where: { id: { in: rows.flatMap((r) => (r.bankAccountId ? [r.bankAccountId] : [])) } }, select: { id: true, name: true } })).map((bank) => [bank.id, bank.name]));
  const users = new Map((await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, username: true, fullName: true } })).map((user) => [user.id, user.fullName || user.username]));
  return rows.map((row) => ({
    id: row.id,
    paymentNo: row.paymentNo,
    branchId: row.branchId,
    partyType: row.partyType,
    partyId: row.partyId,
    partyName: names.get(row.partyId) ?? '',
    methodCd: row.methodCd,
    bankAccountId: row.bankAccountId,
    bankAccountName: row.bankAccountId ? (banks.get(row.bankAccountId) ?? null) : null,
    amount: row.amount.toFixed(2),
    allocations: row.allocations as unknown as PaymentAllocationDto[],
    unallocated: row.unallocated.toFixed(2),
    paidAt: row.paidAt.toISOString(),
    reference: row.reference,
    createdBy: users.get(row.createdById) ?? '',
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function getPayment(id: string, ctx: { companyId: string }): Promise<PartyPaymentDto> {
  const row = await prisma.partyPayment.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!row) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  return (await toDto([row], ctx.companyId))[0]!;
}

export async function listPayments(query: ListPaymentsQuery, ctx: { companyId: string }): Promise<PaymentListDto> {
  const where: Prisma.PartyPaymentWhereInput = {
    companyId: ctx.companyId,
    ...(query.partyType ? { partyType: query.partyType } : {}),
    ...(query.partyId ? { partyId: query.partyId } : {}),
    ...((query.from || query.to)
      ? {
          paidAt: {
            ...(query.from ? { gte: kigaliDayStart(query.from) } : {}),
            ...(query.to ? { lt: new Date(kigaliDayStart(query.to).getTime() + 86_400_000) } : {}),
          },
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.partyPayment.findMany({ where, orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.partyPayment.count({ where }),
  ]);
  return { data: await toDto(rows, ctx.companyId), page: query.page, pageSize: query.pageSize, total };
}

/** The documents a payment can be allocated to, oldest due date first, and the credit already held for the party. */
export async function listOpenDocuments(partyType: PartyType, partyId: string, ctx: { companyId: string }): Promise<OpenDocumentsDto> {
  const name = await partyName(prisma, partyType, partyId, ctx.companyId);
  let documents: OpenDocumentDto[];
  if (partyType === 'CUSTOMER') {
    documents = (await openInvoices(partyId, { companyId: ctx.companyId })).map((row) => ({
      documentId: row.invoiceId,
      reference: `NS ${row.invcNo}`,
      date: row.salesDate,
      dueDate: row.dueDate,
      total: row.totAmt,
      openBalance: row.openBalance,
      overdue: row.overdue,
    }));
  } else {
    const rows = await prisma.purchase.findMany({
      where: { companyId: ctx.companyId, supplierId: partyId, receiptTypeCd: 'P', status: 'APPROVED', openBalance: { gt: 0 } },
      orderBy: [{ purchasedAt: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, purchaseNo: true, purchasedAt: true, totalAmount: true, openBalance: true },
    });
    documents = rows.map((row) => ({
      documentId: row.id,
      reference: `PO ${row.purchaseNo}`,
      date: toKigaliIsoDate(row.purchasedAt),
      dueDate: null,
      total: row.totalAmount.toFixed(2),
      openBalance: row.openBalance.toFixed(2),
      overdue: false,
    }));
  }
  const credit = await prisma.partyCredit.findUnique({ where: { companyId_partyType_partyId: { companyId: ctx.companyId, partyType, partyId } } });
  return { partyType, partyId, partyName: name, documents, credit: (credit?.balance ?? new Prisma.Decimal(0)).toFixed(2) };
}
