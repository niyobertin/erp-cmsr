
import {
  Decimal,
  addDaysIso,
  receiptLabel,
  toKigaliIsoDate,
  type CustomerCreditDto,
  type StatementDto,
  type StatementLineDto,
  type StatementQuery,
} from '@cmsr/shared';
import { AppError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { outstandingBalance } from '../sales/ar.service.js';

/**
 * Customer statement (CMSR-40): what a customer was invoiced on credit, what was refunded, and the running
 * balance. Only real fiscal documents count: approved normal sales (NS) with a credit payment line, and approved
 * normal refunds (NR) of them. Training, proforma and copy documents never appear (AGENTS §5.5).
 *
 * Money received from the customer (customer receipts, CMSR-70) will add PAYMENT lines through `paymentLines()`;
 * until that step exists the statement has no payment lines, and the closing balance equals the open balance.
 */
const CREDIT_METHOD = '02';
type Money = Decimal.Value;
const d2 = (value: Money) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

type Entry = { sortAt: number; invcNo: number; line: Omit<StatementLineDto, 'balance'> };

/** CMSR-70 plugs in here: customer receipts as `PAYMENT` entries (credit side). None exist yet. */
async function paymentLines(_customerId: string, _companyId: string): Promise<Entry[]> {
  return [];
}

export async function getCustomerCredit(customerId: string, ctx: { companyId: string }): Promise<CustomerCreditDto> {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, companyId: ctx.companyId },
    select: { id: true, creditLimit: true, paymentTermDays: true },
  });
  if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  const limit = new Decimal(customer.creditLimit.toString());
  const outstanding = new Decimal((await outstandingBalance(prisma, customer.id, ctx.companyId)).toString());
  return {
    customerId: customer.id,
    limit: d2(limit),
    outstanding: d2(outstanding),
    available: d2(Decimal.max(limit.minus(outstanding), 0)),
    paymentTermDays: customer.paymentTermDays,
  };
}

export async function getStatement(
  customerId: string,
  query: StatementQuery,
  ctx: { companyId: string },
): Promise<StatementDto> {
  const customer = await prisma.customer.findFirst({ where: { id: customerId, companyId: ctx.companyId } });
  if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
  const to = query.to ?? toKigaliIsoDate();
  const from = query.from ?? addDaysIso(to, -90);
  if (from > to) {
    throw new AppError(400, 'STATEMENT_RANGE_INVALID', 'The start date is after the end date', {
      fieldErrors: { from: ['The start date is after the end date'] },
    });
  }
  const company = await prisma.company.findUniqueOrThrow({
    where: { id: ctx.companyId },
    select: { tradeName: true, tin: true, addressLine1: true, addressLine2: true },
  });

  const documents = await prisma.salesInvoice.findMany({
    where: {
      companyId: ctx.companyId,
      customerId,
      salesType: 'NORMAL',
      status: { in: ['APPROVED', 'REFUNDED'] },
    },
    orderBy: [{ confirmedAt: 'asc' }, { invcNo: 'asc' }],
    select: {
      id: true,
      invcNo: true,
      salesType: true,
      receiptType: true,
      originalInvoiceId: true,
      confirmedAt: true,
      createdAt: true,
      totAmt: true,
      payments: { select: { methodCd: true, amount: true } },
    },
  });

  // Credit still owed per credit invoice: a refund only cancels what is still owed on its original sale.
  const creditLeft = new Map<string, Decimal>();
  const entries: Entry[] = [];
  for (const doc of documents) {
    const at = doc.confirmedAt ?? doc.createdAt;
    const label = receiptLabel(doc.salesType, doc.receiptType);
    if (doc.receiptType === 'SALE') {
      const credit = doc.payments
        .filter((payment) => payment.methodCd === CREDIT_METHOD)
        .reduce((sum, payment) => sum.plus(payment.amount.toString()), new Decimal(0));
      if (credit.lessThanOrEqualTo(0)) continue;
      creditLeft.set(doc.id, credit);
      entries.push({
        sortAt: at.getTime(),
        invcNo: doc.invcNo,
        line: {
          date: toKigaliIsoDate(at),
          kind: 'INVOICE',
          reference: `${label} ${doc.invcNo}`,
          invoiceId: doc.id,
          description: 'Credit sale',
          debit: d2(credit),
          credit: '0.00',
        },
      });
    } else if (doc.originalInvoiceId && creditLeft.has(doc.originalInvoiceId)) {
      const left = creditLeft.get(doc.originalInvoiceId)!;
      const applied = Decimal.min(new Decimal(doc.totAmt.toString()), left);
      if (applied.lessThanOrEqualTo(0)) continue;
      creditLeft.set(doc.originalInvoiceId, left.minus(applied));
      const original = documents.find((candidate) => candidate.id === doc.originalInvoiceId);
      entries.push({
        sortAt: at.getTime(),
        invcNo: doc.invcNo,
        line: {
          date: toKigaliIsoDate(at),
          kind: 'REFUND',
          reference: `${label} ${doc.invcNo}`,
          invoiceId: doc.id,
          description: original ? `Refund of NS ${original.invcNo}` : 'Refund',
          debit: '0.00',
          credit: d2(applied),
        },
      });
    }
  }
  entries.push(...(await paymentLines(customerId, ctx.companyId)));
  entries.sort((a, b) => a.sortAt - b.sortAt || a.invcNo - b.invcNo);

  let balance = new Decimal(0);
  let opening = new Decimal(0);
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);
  const lines: StatementLineDto[] = [];
  for (const entry of entries) {
    balance = balance.plus(entry.line.debit).minus(entry.line.credit);
    if (entry.line.date < from) {
      opening = balance;
    } else if (entry.line.date <= to) {
      totalDebit = totalDebit.plus(entry.line.debit);
      totalCredit = totalCredit.plus(entry.line.credit);
      lines.push({ ...entry.line, balance: d2(balance) });
    }
  }
  const closing = opening.plus(totalDebit).minus(totalCredit);
  return {
    customer: {
      id: customer.id,
      custNo: customer.custNo,
      name: customer.name,
      tin: customer.tin,
      paymentTermDays: customer.paymentTermDays,
      creditLimit: customer.creditLimit.toFixed(2),
    },
    company: {
      tradeName: company.tradeName,
      tin: company.tin,
      address: [company.addressLine1, company.addressLine2].filter(Boolean).join(', '),
    },
    from,
    to,
    openingBalance: d2(opening),
    lines,
    totalDebit: d2(totalDebit),
    totalCredit: d2(totalCredit),
    closingBalance: d2(closing),
  };
}

