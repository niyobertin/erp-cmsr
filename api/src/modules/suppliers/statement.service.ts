import {
  Decimal,
  addDaysIso,
  toKigaliIsoDate,
  type StatementQuery,
  type SupplierBalanceDto,
  type SupplierStatementDto,
  type SupplierStatementLineDto,
} from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { supplierBalance, type ApContext } from '../purchases/ap.service.js';

/**
 * Supplier statement (CMSR-42): what we bought on credit, what we returned and what we paid, with the balance due
 * after each line. Only approved purchases paid with type 02 (credit), their returns, and supplier payments
 * (CMSR-70) count, and only documents of the caller's branches. The closing balance is the AP balance of
 * `ap.service` (Σ open balances − advances): both read the same figures.
 */
const CREDIT = '02';
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

type Entry = { sortAt: number; seq: number; line: Omit<SupplierStatementLineDto, 'balance'>; allocations?: { documentId: string; amount: string }[] };

export async function getSupplierBalance(supplierId: string, ctx: ApContext): Promise<SupplierBalanceDto> {
  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, companyId: ctx.companyId }, select: { id: true } });
  if (!supplier) throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found');
  const { owed, advance, balance } = await supplierBalance(supplierId, ctx);
  return { supplierId, owed: d2(owed), advance: d2(advance), balance: d2(balance) };
}

export async function getSupplierStatement(supplierId: string, query: StatementQuery, ctx: ApContext): Promise<SupplierStatementDto> {
  const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, companyId: ctx.companyId } });
  if (!supplier) throw new AppError(404, 'SUPPLIER_NOT_FOUND', 'Supplier not found');
  const to = query.to ?? toKigaliIsoDate();
  const from = query.from ?? addDaysIso(to, -90);
  if (from > to) {
    throw new AppError(400, 'STATEMENT_RANGE_INVALID', 'The start date is after the end date', { fieldErrors: { from: ['The start date is after the end date'] } });
  }
  const company = await prisma.company.findUniqueOrThrow({
    where: { id: ctx.companyId },
    select: { tradeName: true, tin: true, addressLine1: true, addressLine2: true },
  });
  const branchFilter = ctx.branchIds ? { branchId: { in: ctx.branchIds } } : {};

  const purchases = await prisma.purchase.findMany({
    where: { companyId: ctx.companyId, ...branchFilter, supplierId, status: { in: ['APPROVED', 'REFUNDED'] } },
    orderBy: [{ purchasedAt: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, purchaseNo: true, receiptTypeCd: true, paymentTypeCd: true, originalPurchaseId: true, purchasedAt: true, createdAt: true, totalAmount: true },
  });
  const payments = await prisma.partyPayment.findMany({
    where: { companyId: ctx.companyId, ...branchFilter, partyType: 'SUPPLIER', partyId: supplierId },
    orderBy: [{ paidAt: 'asc' }, { createdAt: 'asc' }],
  });

  type Event = { sortAt: number; seq: number; purchase?: (typeof purchases)[number]; payment?: (typeof payments)[number] };
  const events: Event[] = [
    ...purchases.map((purchase, index) => ({ sortAt: purchase.purchasedAt.getTime(), seq: index, purchase })),
    ...payments.map((payment, index) => ({ sortAt: payment.paidAt.getTime(), seq: purchases.length + index, payment })),
  ];
  events.sort((a, b) => a.sortAt - b.sortAt || a.seq - b.seq);

  // owedLeft: what is still owed on each credit purchase. Payments reduce it by what they were allocated to it, and a
  // return only cancels what is still owed (the same rule that reduces Purchase.openBalance).
  const owedLeft = new Map<string, Decimal>();
  const entries: Entry[] = [];
  for (const event of events) {
    if (event.payment) {
      const payment = event.payment;
      const allocations = (payment.allocations as unknown as { documentId: string; amount: string }[]) ?? [];
      for (const allocation of allocations) {
        const left = owedLeft.get(allocation.documentId);
        if (left) owedLeft.set(allocation.documentId, Decimal.max(left.minus(allocation.amount), 0));
      }
      entries.push({
        sortAt: event.sortAt,
        seq: event.seq,
        line: {
          date: toKigaliIsoDate(payment.paidAt),
          kind: 'PAYMENT',
          reference: `PAY ${payment.paymentNo}`,
          documentId: null,
          description: payment.reference ? `Payment made (${payment.reference})` : 'Payment made',
          purchased: '0.00',
          reduced: d2(payment.amount.toString()),
        },
      });
      continue;
    }
    const purchase = event.purchase!;
    const date = toKigaliIsoDate(purchase.purchasedAt);
    if (purchase.receiptTypeCd === 'P') {
      if (purchase.paymentTypeCd !== CREDIT) continue;
      const total = new Decimal(purchase.totalAmount.toString());
      owedLeft.set(purchase.id, total);
      entries.push({
        sortAt: event.sortAt,
        seq: event.seq,
        line: { date, kind: 'PURCHASE', reference: `PO ${purchase.purchaseNo}`, documentId: purchase.id, description: 'Purchase on credit', purchased: d2(total), reduced: '0.00' },
      });
    } else if (purchase.originalPurchaseId && owedLeft.has(purchase.originalPurchaseId)) {
      const left = owedLeft.get(purchase.originalPurchaseId)!;
      const applied = Decimal.min(new Decimal(purchase.totalAmount.toString()), left);
      if (applied.lessThanOrEqualTo(0)) continue;
      owedLeft.set(purchase.originalPurchaseId, left.minus(applied));
      const original = purchases.find((candidate) => candidate.id === purchase.originalPurchaseId);
      entries.push({
        sortAt: event.sortAt,
        seq: event.seq,
        line: {
          date,
          kind: 'RETURN',
          reference: `PR ${purchase.purchaseNo}`,
          documentId: purchase.id,
          description: original ? `Return of PO ${original.purchaseNo}` : 'Return',
          purchased: '0.00',
          reduced: d2(applied),
        },
      });
    }
  }

  let balance = new Decimal(0);
  let opening = new Decimal(0);
  let totalPurchased = new Decimal(0);
  let totalReduced = new Decimal(0);
  const lines: SupplierStatementLineDto[] = [];
  for (const entry of entries) {
    balance = balance.plus(entry.line.purchased).minus(entry.line.reduced);
    if (entry.line.date < from) opening = balance;
    else if (entry.line.date <= to) {
      totalPurchased = totalPurchased.plus(entry.line.purchased);
      totalReduced = totalReduced.plus(entry.line.reduced);
      lines.push({ ...entry.line, balance: d2(balance) });
    }
  }
  return {
    supplier: { id: supplier.id, name: supplier.name, tin: supplier.tin, paymentTermDays: supplier.paymentTermDays },
    company: { tradeName: company.tradeName, tin: company.tin ?? '', address: [company.addressLine1, company.addressLine2].filter(Boolean).join(', ') },
    from,
    to,
    openingBalance: d2(opening),
    lines,
    totalPurchased: d2(totalPurchased),
    totalReduced: d2(totalReduced),
    closingBalance: d2(opening.plus(totalPurchased).minus(totalReduced)),
  };
}
