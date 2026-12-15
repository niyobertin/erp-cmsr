import { Decimal, receiptLabel, stockDirection } from '@cmsr/shared';
import { methodRule, postEntry, type PostingLine, type Tx } from './ledger.service.js';

/**
 * Automatic postings (CMSR-71). Each business event calls its hook from inside its own transaction; a hook posts
 * one balanced entry (idempotent by event) and only for APPROVED tax documents. Training, proforma and copy
 * documents never post. Amounts come from the stored documents, never recomputed from prices.
 */
const d2 = (value: Decimal.Value) => new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const sum = (values: Decimal.Value[]) => values.reduce<Decimal>((total, value) => total.plus(value), new Decimal(0));

/** One side of the entry per payment method: the sale's payments, with any rounding left over on cash. */
function paymentSide(payments: { methodCd: string; amount: Decimal.Value }[], total: Decimal): Map<string, Decimal> {
  const byRule = new Map<string, Decimal>();
  for (const payment of payments) {
    const rule = methodRule(payment.methodCd);
    byRule.set(rule, (byRule.get(rule) ?? new Decimal(0)).plus(payment.amount));
  }
  const gap = total.minus(sum([...byRule.values()]));
  if (!gap.isZero()) byRule.set('METHOD_01', (byRule.get('METHOD_01') ?? new Decimal(0)).plus(gap));
  return byRule;
}

const asLines = (side: Map<string, Decimal>, direction: 'debit' | 'credit'): PostingLine[] =>
  [...side.entries()].map(([rule, amount]) => (direction === 'debit' ? { rule, debit: amount } : { rule, credit: amount }));

/** A sale or a refund of an APPROVED normal receipt: money, sales, VAT and (for goods) cost of goods sold. */
async function postReceipt(tx: Tx, invoiceId: string, kind: 'SALE' | 'REFUND'): Promise<void> {
  const invoice = await tx.salesInvoice.findUnique({
    where: { id: invoiceId },
    include: { payments: true, lines: { include: { item: { select: { itemTyCd: true } } } } },
  });
  if (!invoice || !['APPROVED', 'REFUNDED'].includes(invoice.status) || invoice.salesType !== 'NORMAL' || invoice.receiptType !== kind) return;
  const total = d2(invoice.totAmt.toString());
  const tax = d2(invoice.totTaxAmt.toString());
  const cost = d2(sum(invoice.lines.filter((line) => line.item.itemTyCd !== 'SERVICE').map((line) => line.costAmt.toString())));
  const money = paymentSide(invoice.payments.map((p) => ({ methodCd: p.methodCd, amount: p.amount.toString() })), total);
  const sale = kind === 'SALE';
  const lines: PostingLine[] = [
    ...asLines(money, sale ? 'debit' : 'credit'),
    sale ? { rule: 'SALES', credit: total.minus(tax) } : { rule: 'SALES', debit: total.minus(tax) },
    sale ? { rule: 'VAT_PAYABLE', credit: tax } : { rule: 'VAT_PAYABLE', debit: tax },
    sale ? { rule: 'COGS', debit: cost } : { rule: 'COGS', credit: cost },
    sale ? { rule: 'INVENTORY', credit: cost } : { rule: 'INVENTORY', debit: cost },
  ];
  await postEntry(tx, {
    companyId: invoice.companyId,
    branchId: invoice.branchId,
    date: invoice.confirmedAt ?? new Date(),
    sourceType: kind,
    sourceId: invoice.id,
    memo: `${receiptLabel(invoice.salesType, invoice.receiptType)} ${invoice.invcNo}`,
    lines,
  });
}

/** Goods bought: Dr Inventory + VAT receivable, Cr AP (credit part) or cash / bank. A return reverses it. */
async function postPurchase(tx: Tx, purchaseId: string): Promise<void> {
  const purchase = await tx.purchase.findUnique({ where: { id: purchaseId } });
  if (!purchase || purchase.status !== 'APPROVED') return;
  const total = d2(purchase.totalAmount.toString());
  const tax = d2(purchase.totTaxAmt.toString());
  const isReturn = purchase.receiptTypeCd === 'R';
  const credit = purchase.paymentTypeCd === '02' ? total : Decimal.min(d2(purchase.openBalance.toString()), total);
  const paid = total.minus(credit);
  const payRule = methodRule(purchase.paymentTypeCd === '02' ? '01' : purchase.paymentTypeCd);
  const goods: PostingLine = isReturn ? { rule: 'INVENTORY', credit: total.minus(tax) } : { rule: 'INVENTORY', debit: total.minus(tax) };
  const vat: PostingLine = isReturn ? { rule: 'VAT_RECEIVABLE', credit: tax } : { rule: 'VAT_RECEIVABLE', debit: tax };
  // A return of a credit purchase lowers what is owed; of a paid one, the supplier gives money back.
  const creditSide = purchase.paymentTypeCd === '02' ? total : credit;
  const paidSide = total.minus(creditSide);
  await postEntry(tx, {
    companyId: purchase.companyId,
    branchId: purchase.branchId,
    date: purchase.purchasedAt,
    sourceType: 'PURCHASE',
    sourceId: purchase.id,
    memo: `${isReturn ? 'Purchase return' : 'Purchase'} ${purchase.purchaseNo}`,
    lines: [
      goods,
      vat,
      isReturn
        ? { rule: 'PAYABLE', debit: creditSide }
        : { rule: 'PAYABLE', credit: credit },
      isReturn ? { rule: payRule, debit: paidSide } : { rule: payRule, credit: paid },
    ],
  });
}

/** An approved import: the landed cost enters inventory, owed to the customs / import side. */
async function postImport(tx: Tx, importItemId: string): Promise<void> {
  const row = await tx.importItem.findUnique({ where: { id: importItemId } });
  if (!row || row.statusCd !== '3' || !row.landedCost) return;
  const value = d2(row.landedCost.toString());
  await postEntry(tx, {
    companyId: row.companyId,
    branchId: row.branchId,
    date: new Date(),
    sourceType: 'IMPORT',
    sourceId: row.id,
    memo: `Import ${row.dclNo}`,
    lines: [
      { rule: 'INVENTORY', debit: value },
      { rule: 'CUSTOMS_PAYABLE', credit: value },
    ],
  });
}

/** A stock adjustment or count difference: lost / discarded stock is an expense, found stock the reverse. */
async function postStockMovement(tx: Tx, movementId: string): Promise<void> {
  const movement = await tx.stockMovement.findUnique({ where: { id: movementId }, include: { lines: true } });
  if (!movement) return;
  const direction = stockDirection(movement.sarTyCd);
  if (!direction) return;
  const value = d2(sum(movement.lines.map((line) => new Decimal(line.qty.toString()).times(Decimal.max(line.unitCost.toString(), line.unitPrice.toString())))));
  const out = direction === 'OUT';
  await postEntry(tx, {
    companyId: movement.companyId,
    branchId: movement.branchId,
    date: movement.occurredAt,
    sourceType: 'STOCK',
    sourceId: movement.id,
    memo: movement.remark ?? `Stock ${out ? 'out' : 'in'} ${movement.sarNo}`,
    lines: [
      out ? { rule: 'SHRINKAGE', debit: value } : { rule: 'INVENTORY', debit: value },
      out ? { rule: 'INVENTORY', credit: value } : { rule: 'SHRINKAGE', credit: value },
    ],
  });
}

/** Where the money of a payment sits: the ledger account of the chosen bank account, else the payment method's account. */
async function moneyAccount(tx: Tx, companyId: string, methodCd: string, bankAccountId: string | null): Promise<PostingLine> {
  if (bankAccountId) {
    const bank = await tx.bankAccount.findUnique({ where: { id: bankAccountId } });
    const account = bank ? await tx.account.findUnique({ where: { companyId_code: { companyId, code: bank.accountId } } }) : null;
    if (account?.active) return { accountId: account.id };
  }
  return { rule: methodRule(methodCd) };
}

/** An expense paid at once: Dr the expense account / Cr cash or bank. */
async function postExpense(tx: Tx, expenseId: string): Promise<void> {
  const expense = await tx.expense.findUnique({ where: { id: expenseId } });
  if (!expense) return;
  const amount = d2(expense.amount.toString());
  const money = await moneyAccount(tx, expense.companyId, expense.methodCd, expense.bankAccountId);
  await postEntry(tx, {
    companyId: expense.companyId,
    branchId: expense.branchId,
    date: expense.spentAt,
    sourceType: 'EXPENSE',
    sourceId: expense.id,
    memo: `${expense.expenseNo}: ${expense.description}`.slice(0, 300),
    userId: expense.createdById,
    lines: [
      expense.accountId ? { accountId: expense.accountId, debit: amount } : { rule: 'EXPENSE_DEFAULT', debit: amount },
      { ...money, credit: amount },
    ],
  });
}

/** A customer receipt (Dr cash/bank, Cr AR) or a supplier payment (Dr AP, Cr cash/bank). */
async function postPayment(tx: Tx, paymentId: string): Promise<void> {
  const payment = await tx.partyPayment.findUnique({ where: { id: paymentId } });
  if (!payment) return;
  const amount = d2(payment.amount.toString());
  const money = await moneyAccount(tx, payment.companyId, payment.methodCd, payment.bankAccountId);
  const customer = payment.partyType === 'CUSTOMER';
  await postEntry(tx, {
    companyId: payment.companyId,
    branchId: payment.branchId,
    date: payment.paidAt,
    sourceType: 'PAYMENT',
    sourceId: payment.id,
    memo: `${customer ? 'Customer receipt' : 'Supplier payment'} ${payment.paymentNo}`,
    lines: customer
      ? [{ ...money, debit: amount }, { rule: 'RECEIVABLE', credit: amount }]
      : [{ rule: 'PAYABLE', debit: amount }, { ...money, credit: amount }],
  });
}

/** Cash put in or taken out of the till by hand. */
async function postCashMovement(tx: Tx, movementId: string): Promise<void> {
  const movement = await tx.cashMovement.findUnique({ where: { id: movementId } });
  if (!movement) return;
  const amount = d2(movement.amount.toString());
  const into = movement.type === 'IN';
  await postEntry(tx, {
    companyId: movement.companyId,
    branchId: movement.branchId,
    date: movement.occurredAt,
    sourceType: 'CASH',
    sourceId: movement.id,
    memo: movement.reason,
    lines: into
      ? [{ rule: 'METHOD_01', debit: amount }, { rule: 'CASH_IN_COUNTER', credit: amount }]
      : [{ rule: 'CASH_OUT_COUNTER', debit: amount }, { rule: 'METHOD_01', credit: amount }],
  });
}

type StoredLine = { code: string; amount: string };

/** Approved payroll run: Dr salaries (gross) + employer contributions / Cr PAYE, RSSB, other deductions and net salaries payable. */
async function postPayroll(tx: Tx, runId: string, userId: string): Promise<void> {
  const run = await tx.payrollRun.findUnique({ where: { id: runId }, include: { payslips: true } });
  if (!run) return;
  const branch = await tx.branch.findFirst({ where: { companyId: run.companyId, isHq: true }, select: { id: true } });
  if (!branch) return;
  const total = (predicate: (code: string) => boolean, key: 'lines' | 'employerLines') =>
    d2(run.payslips.reduce((acc, slip) => (slip[key] as unknown as StoredLine[]).filter((l) => predicate(l.code)).reduce((a, l) => a.plus(l.amount), acc), new Decimal(0)));
  const gross = d2(run.payslips.reduce((acc, slip) => acc.plus(slip.gross.toString()), new Decimal(0)));
  const net = d2(run.payslips.reduce((acc, slip) => acc.plus(slip.netPay.toString()), new Decimal(0)));
  const employer = total(() => true, 'employerLines');
  const paye = total((c) => c === 'PAYE', 'lines');
  const rssb = total((c) => c.startsWith('RSSB_'), 'lines').plus(employer);
  const other = total((c) => c !== 'PAYE' && !c.startsWith('RSSB_'), 'lines');
  await postEntry(tx, {
    companyId: run.companyId,
    branchId: branch.id,
    date: new Date(),
    sourceType: 'PAYROLL',
    sourceId: run.id,
    memo: `Payroll ${run.period}`,
    userId,
    lines: [
      { rule: 'SALARY_EXPENSE', debit: gross },
      { rule: 'EMPLOYER_CONTRIB_EXPENSE', debit: employer },
      { rule: 'PAYE_PAYABLE', credit: paye },
      { rule: 'RSSB_PAYABLE', credit: rssb },
      { rule: 'OTHER_DEDUCTIONS_PAYABLE', credit: other },
      { rule: 'NET_SALARY_PAYABLE', credit: net },
    ],
  });
}

/** Net pay handed to staff: Dr net salaries payable / Cr bank (or the cash / method account). */
async function postPayrollPayment(tx: Tx, runId: string, userId: string, how: { bankAccountId: string | null; methodCd: string }): Promise<void> {
  const run = await tx.payrollRun.findUnique({ where: { id: runId }, include: { payslips: true } });
  if (!run) return;
  const branch = await tx.branch.findFirst({ where: { companyId: run.companyId, isHq: true }, select: { id: true } });
  if (!branch) return;
  const net = d2(run.payslips.reduce((acc, slip) => acc.plus(slip.netPay.toString()), new Decimal(0)));
  const money = await moneyAccount(tx, run.companyId, how.methodCd, how.bankAccountId);
  await postEntry(tx, {
    companyId: run.companyId,
    branchId: branch.id,
    date: new Date(),
    sourceType: 'PAYMENT',
    sourceId: run.id,
    memo: `Salaries paid ${run.period}`,
    userId,
    lines: [{ rule: 'NET_SALARY_PAYABLE', debit: net }, { ...money, credit: net }],
  });
}

export const accountingHook = {
  postPayroll,
  postPayrollPayment,
  postSale: (tx: Tx, invoiceId: string) => postReceipt(tx, invoiceId, 'SALE'),
  postRefund: (tx: Tx, refundId: string) => postReceipt(tx, refundId, 'REFUND'),
  postPurchase,
  postImport,
  postStockMovement,
  postPayment,
  postExpense,
  postCashMovement,
};
