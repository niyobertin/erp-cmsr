/**
 * Sales service module (CMSR-50, CMSR-51).
 *
 * Two-transaction pattern (AGENTS §5):
 *   Tx A (fast, local): validate → prices → stock check → tax engine → invcNo → insert invoice PENDING_SIGNATURE → commit.
 *   POST /trnsSales/saveSales with no transaction open (timeout VSDC_TIMEOUT_MS).
 *   000 → Tx B: signature + counters → APPROVED → receipt text → journal → stock out → audit → commit.
 *   Refund flow (CMSR-51): same pattern, with rcptTyCd 'R', orgInvcNo, salesSttsCd '05', rfdDt, rfdRsnCd.
 */

import { requireTin } from '../../lib/tin.js';
import { invalidateOverview } from '../dashboard/overview.service.js';
import { accountingHook } from '../accounting/accounting.hooks.js';
import { openZReportNo } from '../reports/zNumber.js';
import { blockSales, isOfflineLimitCode } from '../../lib/rraContact.js';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  CODE_CLASSES,
  Decimal,
  INVOICES,
  isVsdcSuccess,
  money as sharedMoney,
  resolvePrice,
  toVsdcDate,
  toVsdcDateTime,
  type CreateSale,
  type CreateProforma,
  type CreatedSaleDto,
  type InvoiceApprovedEvent,
  type NormalizedSaleClient,
  type PriceGroup,
  type SaleQuoteDto,
  type SalesInvoiceDetailDto,
  type SalesType,
  receiptLabel,
  toKigaliIsoDate,
  CREDIT_METHOD_CD,
} from '@cmsr/shared';
import { outstandingBalance } from './ar.service.js';
import { consumeOverride, linkOverrideToInvoice, releaseOverrideOfInvoice } from './overrides.service.js';
import {
  computeLine,
  computeTotals,
  toVsdcNumbers,
  type TaxLineResult,
  type TaxTotals,
} from '@cmsr/tax-engine';
import { renderText, type ReceiptInput } from '@cmsr/receipt-renderer';
import type { SaveSalesBody, SaveSalesResponse, VsdcResponse } from '@cmsr/vsdc-types';
import * as auditService from '../../lib/auditService.js';
import { config } from '../../lib/config.js';
import { AppError, vsdcResultError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { getRedis } from '../../lib/redis.js';
import { VsdcUnavailableError } from '../../lib/vsdc/client.js';
import * as journal from '../journal/journal.service.js';
import { saveFromSaveSales } from '../receipts/signature.service.js';
import { clientFor } from '../rra/rra.service.js';
import * as codes from '../rra/codes.service.js';
import { getSettings } from '../settings/settings.service.js';
import * as ledger from '../stock/stockLedger.service.js';
import { taxRates } from '../stock/stock.tax.js';
import { resolveSaleClient } from './clientRules.js';
import { receiptHtml } from './receiptHtml.js';
import { assertSellable } from './stockCheck.service.js';
import { saleWarehouseId } from './warehouse.js';

/* ---------- Context ---------- */

export type SaleContext = {
  userId: string;
  companyId: string;
  branchId: string;
  deviceId: string;
  ip?: string;
  canOverridePrice: boolean;
  /** OPEN cash shift of the device (requireOpenShift). Also looked up in Tx A when absent. */
  shiftId?: string;
};

/* ---------- Accounting hook (CMSR-71) ---------- */

/** Journal postings of business events live in the accounting module; re-exported for the callers that already import it from here. */
export { accountingHook };

/* ---------- Pricing ---------- */

type PricedLine = {
  item: Prisma.ItemGetPayload<object>;
  qty: Decimal;
  unitPrice: Decimal;
  discountRate: Decimal;
  tax: TaxLineResult;
};

type PricedCart = {
  client: NormalizedSaleClient & { customerId: string | null };
  warehouseId: string;
  lines: PricedLine[];
  totals: TaxTotals;
  totDiscount: Decimal;
  rates: Record<string, Decimal>;
  payments: { methodCd: string; amount: Decimal; reference: string | null }[];
  paid: Decimal;
  change: Decimal;
  due: Decimal;
  /** CMSR-55: Σ of the payment lines with method 02 (credit): the open receivable of this sale. */
  creditAmount: Decimal;
  /** Payment terms of the customer, used for the due date of a credit sale. */
  paymentTermDays: number;
};

/** Quote a sale without saving, printing or calling the VSDC. */
export async function quote(
  input: CreateSale,
  ctx: SaleContext,
  options: { requirePayment?: boolean } = {},
): Promise<SaleQuoteDto> {
  return prisma.$transaction(async (tx) => {
    const cart = await priceCart(tx, input, ctx, {
      lock: false,
      requirePayment: options.requirePayment ?? true,
    });
    return {
      lines: cart.lines.map((line, index) => ({
        itemSeq: index + 1,
        itemId: line.item.id,
        itemCd: line.item.itemCd,
        itemName: line.item.name,
        qty: line.qty.toFixed(3),
        unitPrice: d2(line.unitPrice),
        supplyAmt: d2(line.tax.supplyAmt),
        discountRate: line.discountRate.toFixed(2),
        discountAmt: d2(line.tax.discountAmt),
        taxTyCd: line.tax.taxTyCd,
        taxableAmt: d2(line.tax.taxableAmt),
        taxAmt: d2(line.tax.taxAmt),
        totalAmt: d2(line.tax.totalAmt),
      })),
      totals: {
        totItemCnt: cart.lines.length,
        taxblAmtA: d2(cart.totals.taxblAmtA),
        taxblAmtB: d2(cart.totals.taxblAmtB),
        taxblAmtC: d2(cart.totals.taxblAmtC),
        taxblAmtD: d2(cart.totals.taxblAmtD),
        taxRtA: d2(cart.totals.taxRtA),
        taxRtB: d2(cart.totals.taxRtB),
        taxRtC: d2(cart.totals.taxRtC),
        taxRtD: d2(cart.totals.taxRtD),
        taxAmtA: d2(cart.totals.taxAmtA),
        taxAmtB: d2(cart.totals.taxAmtB),
        taxAmtC: d2(cart.totals.taxAmtC),
        taxAmtD: d2(cart.totals.taxAmtD),
        totTaxblAmt: d2(cart.totals.totTaxblAmt),
        totTaxAmt: d2(cart.totals.totTaxAmt),
        totAmt: d2(cart.totals.totAmt),
        totDiscount: d2(cart.totDiscount),
      },
      client: cart.client,
      change: d2(cart.change),
      paid: d2(cart.paid),
      due: d2(cart.due),
    };
  });
}

/**
 * The pmtTyCd of the saveSales header. A sale that is entirely on credit is 02 (credit); credit plus cash
 * is 03 (cash/credit, RRA code class 07); any other mix keeps the largest payment method.
 */
function invoicePaymentType(
  payments: { methodCd: string }[],
  largest: string | null,
): string | null {
  const credit = payments.some((payment) => payment.methodCd === CREDIT_METHOD_CD);
  if (!credit) return largest;
  const others = payments.filter((payment) => payment.methodCd !== CREDIT_METHOD_CD);
  if (others.length === 0) return CREDIT_METHOD_CD;
  return others.every((payment) => payment.methodCd === '01') ? '03' : largest;
}

/** 2-decimal string of any decimal. */
const d2 = (value: Decimal.Value | Prisma.Decimal) => sharedMoney(String(value)).toFixed(2);

/**
 * Validates and prices the cart (everything except signing). With `lock`, the stock check takes row
 * locks (inside Tx A); the quote runs it without locks.
 */
async function priceCart(
  tx: Prisma.TransactionClient,
  input: CreateSale,
  ctx: SaleContext,
  options: { lock: boolean; requirePayment: boolean; allowCredit?: boolean },
): Promise<PricedCart> {
  if (options.requirePayment && input.payments.length === 0) {
    throw new AppError(422, 'PAYMENT_REQUIRED', 'At least one payment is required', {
      field: 'payments',
    });
  }
  const client = await resolveSaleClient(tx, input, { companyId: ctx.companyId });
  const warehouseId = await saleWarehouseId(tx, {
    branchId: ctx.branchId,
    companyId: ctx.companyId,
    warehouseId: input.warehouseId,
  });
  const settings = await getSettings({ companyId: ctx.companyId });

  const itemIds = [...new Set(input.lines.map((line) => line.itemId))];
  const items = new Map(
    (await tx.item.findMany({ where: { id: { in: itemIds }, companyId: ctx.companyId } })).map(
      (item) => [item.id, item],
    ),
  );
  const priceGroup = client.customerId
    ? await tx.customer.findUnique({
        where: { id: client.customerId },
        select: { priceGroup: true, paymentTermDays: true },
      })
    : null;
  const group = (priceGroup?.priceGroup ?? null) as PriceGroup | null;
  const rates = await taxRates(tx, ['A', 'B', 'C', 'D']);

  const lines = input.lines.map((line, index): PricedLine => {
    const item = items.get(line.itemId);
    if (!item)
      throw new AppError(404, 'ITEM_NOT_FOUND', 'Item not found', {
        field: `lines.${index}.itemId`,
        itemId: line.itemId,
      });
    if (!item.active)
      throw new AppError(422, 'ITEM_INACTIVE', `${item.name} is deactivated and cannot be sold`, {
        field: `lines.${index}.itemId`,
      });
    const listPrice = resolvePrice(item, group);
    const unitPrice = line.unitPrice !== undefined ? sharedMoney(line.unitPrice) : listPrice;
    if (!unitPrice.equals(listPrice) && !ctx.canOverridePrice) {
      throw new AppError(
        403,
        'PRICE_OVERRIDE_FORBIDDEN',
        `Only a manager can change the price of ${item.name}`,
        { field: `lines.${index}.unitPrice` },
      );
    }
    const discountRate = new Decimal(line.discountRate ?? 0);
    if (discountRate.greaterThan(settings.maxLineDiscountPct) && !ctx.canOverridePrice) {
      throw new AppError(
        403,
        'DISCOUNT_LIMIT_EXCEEDED',
        `Discounts above ${settings.maxLineDiscountPct} % need a manager`,
        { field: `lines.${index}.discountRate` },
      );
    }
    const qty = new Decimal(line.qty);
    const tax = computeLine({ qty, unitPrice, discountRate, taxTyCd: item.taxTyCd }, rates);
    return { item, qty, unitPrice, discountRate, tax };
  });

  const stockInput = {
    companyId: ctx.companyId,
    warehouseId,
    lines: lines.map((line) => ({ itemId: line.item.id, qty: line.qty })),
  };
  if (options.lock) await assertSellable(tx, stockInput);
  const totals = computeTotals(
    lines.map((line) => line.tax),
    rates,
  );
  const totDiscount = lines.reduce((sum, line) => sum.plus(line.tax.discountAmt), new Decimal(0));

  // Payments: Σ must cover the total; only cash may exceed it (change is given back).
  for (const [index, payment] of input.payments.entries())
    await codes.assertValid(
      CODE_CLASSES.PAYMENT_METHOD,
      payment.methodCd,
      `payments.${index}.methodCd`,
      tx,
    );
  const paid = input.payments.reduce((sum, payment) => sum.plus(payment.amount), new Decimal(0));
  const total = new Decimal(totals.totAmt.toString());
  const excess = paid.minus(total);
  const cashPaid = input.payments
    .filter((payment) => payment.methodCd === '01')
    .reduce((sum, payment) => sum.plus(payment.amount), new Decimal(0));
  if (options.requirePayment && excess.isNegative())
    throw new AppError(422, 'PAYMENT_TOO_LOW', `${d2(excess.abs())} RWF still to pay`, {
      field: 'payments',
      due: d2(excess.abs()),
    });
  if (options.requirePayment && excess.greaterThan(0) && excess.greaterThan(cashPaid)) {
    throw new AppError(
      422,
      'PAYMENT_TOO_HIGH',
      'Only cash can be more than the total (the difference is the change)',
      { field: 'payments' },
    );
  }
  // CMSR-55 credit sale: the unpaid part is a payment line with method 02. It needs a known customer
  // (a walk-in cannot owe money) and only exists on real sales, never on training or proforma documents.
  const creditAmount = input.payments
    .filter((payment) => payment.methodCd === CREDIT_METHOD_CD)
    .reduce((sum, payment) => sum.plus(payment.amount), new Decimal(0));
  if (creditAmount.greaterThan(0)) {
    if (options.allowCredit === false) {
      throw new AppError(422, 'CREDIT_NOT_ALLOWED', 'Credit is only allowed on a normal sale', {
        field: 'payments',
      });
    }
    if (!client.customerId) {
      throw new AppError(
        422,
        'CREDIT_CUSTOMER_REQUIRED',
        'Choose a registered customer to sell on credit: a walk-in customer cannot owe money',
        { field: 'customerId' },
      );
    }
  }
  const change =
    options.requirePayment && excess.greaterThan(0)
      ? Decimal.min(excess, cashPaid)
      : new Decimal(0);
  // Stored payments are net of change: the cash line is reduced by the change given back.
  let toReduce = change;
  const payments = input.payments.map((payment) => {
    let amountPaid = new Decimal(payment.amount);
    if (payment.methodCd === '01' && toReduce.greaterThan(0)) {
      const cut = Decimal.min(toReduce, amountPaid);
      amountPaid = amountPaid.minus(cut);
      toReduce = toReduce.minus(cut);
    }
    return {
      methodCd: payment.methodCd,
      amount: sharedMoney(amountPaid),
      reference: payment.reference ?? null,
    };
  });
  return {
    client,
    warehouseId,
    lines,
    totals,
    totDiscount,
    rates,
    payments: payments.filter((payment) => payment.amount.greaterThan(0)),
    paid,
    change,
    due: excess.isNegative() ? excess.abs() : new Decimal(0),
    creditAmount,
    paymentTermDays: priceGroup?.paymentTermDays ?? 0,
  };
}

/* ---------- saveSales payload ---------- */

export type InvoiceWithLines = Prisma.SalesInvoiceGetPayload<{
  include: { lines: true; payments: true };
}>;

export const SAVE_SALES_PATH = '/trnsSales/saveSales';

const SALES_TYPE_CODES: Record<SalesType, SaveSalesBody['salesTyCd']> = {
  NORMAL: 'N',
  COPY: 'C',
  TRAINING: 'T',
  PROFORMA: 'P',
};

/** saveSales body without tin / bhfId (the client adds the device's), exactly as the issue sample. */
export function toSaveSalesBody(
  invoice: InvoiceWithLines,
  context: {
    company: { tradeName: string; addressLine1: string };
    branch: { topMessage: string | null; bottomMessage: string | null };
    user: { username: string; fullName: string | null };
  },
): Omit<SaveSalesBody, 'tin' | 'bhfId'> {
  const cfmDt = toVsdcDateTime(invoice.confirmedAt!);
  const user = context.user.fullName || context.user.username;
  return {
    invcNo: invoice.invcNo,
    orgInvcNo: 0,
    custTin: invoice.custTin,
    prcOrdCd: invoice.purchaseCode,
    custNm: invoice.custName,
    salesTyCd: SALES_TYPE_CODES[invoice.salesType],
    rcptTyCd: invoice.receiptType === 'SALE' ? 'S' : 'R',
    pmtTyCd: invoice.paymentTypeCd ?? '01',
    salesSttsCd: '02',
    cfmDt,
    salesDt: toVsdcDate(invoice.confirmedAt!),
    stockRlsDt:
      invoice.salesType === 'NORMAL' && invoice.stockReleasedAt
        ? toVsdcDateTime(invoice.stockReleasedAt)
        : null,
    cnclReqDt: null,
    cnclDt: null,
    rfdDt: null,
    rfdRsnCd: null,
    totItemCnt: invoice.totItemCnt,
    ...toVsdcNumbers({
      taxblAmtA: new Decimal(invoice.taxblAmtA.toString()),
      taxblAmtB: new Decimal(invoice.taxblAmtB.toString()),
      taxblAmtC: new Decimal(invoice.taxblAmtC.toString()),
      taxblAmtD: new Decimal(invoice.taxblAmtD.toString()),
      taxRtA: new Decimal(invoice.taxRtA.toString()),
      taxRtB: new Decimal(invoice.taxRtB.toString()),
      taxRtC: new Decimal(invoice.taxRtC.toString()),
      taxRtD: new Decimal(invoice.taxRtD.toString()),
      taxAmtA: new Decimal(invoice.taxAmtA.toString()),
      taxAmtB: new Decimal(invoice.taxAmtB.toString()),
      taxAmtC: new Decimal(invoice.taxAmtC.toString()),
      taxAmtD: new Decimal(invoice.taxAmtD.toString()),
      totTaxblAmt: new Decimal(invoice.totTaxblAmt.toString()),
      totTaxAmt: new Decimal(invoice.totTaxAmt.toString()),
      totAmt: new Decimal(invoice.totAmt.toString()),
    }),
    prchrAcptcYn: 'N',
    remark: invoice.remark,
    regrId: context.user.username,
    regrNm: user,
    modrId: context.user.username,
    modrNm: user,
    receipt: {
      custTin: invoice.custTin,
      custMblNo: invoice.custMobile,
      rptNo: invoice.zReportNo ?? 1,
      trdeNm: context.company.tradeName,
      adrs: context.company.addressLine1,
      topMsg: context.branch.topMessage,
      btmMsg: context.branch.bottomMessage,
      prchrAcptcYn: 'N',
    },
    itemList: [...invoice.lines]
      .sort((a, b) => a.itemSeq - b.itemSeq)
      .map((line, index) => ({
        itemSeq: index + 1,
        itemCd: line.itemCd,
        itemClsCd: line.itemClsCd,
        itemNm: line.itemName,
        bcd: line.barcode,
        pkgUnitCd: line.pkgUnitCd,
        pkg: Number(line.pkg.toString()),
        qtyUnitCd: line.qtyUnitCd,
        qty: Number(line.qty.toString()),
        prc: Number(d2(line.unitPrice)),
        splyAmt: Number(d2(line.supplyAmt)),
        dcRt: Number(line.discountRate.toString()),
        dcAmt: Number(d2(line.discountAmt)),
        isrccCd: null,
        isrccNm: null,
        isrcRt: null,
        isrcAmt: null,
        taxTyCd: line.taxTyCd,
        taxblAmt: Number(d2(line.taxableAmt)),
        taxAmt: Number(d2(line.taxAmt)),
        totAmt: Number(d2(line.totalAmt)),
      })),
  };
}

/** saveSales body for Normal Refund (NR), differing from toSaveSalesBody in: rcptTyCd, orgInvcNo, salesSttsCd, rfdDt, rfdRsnCd. */
export function toSaveSalesBodyNR(
  invoice: InvoiceWithLines,
  context: {
    company: { tradeName: string; addressLine1: string };
    branch: { topMessage: string | null; bottomMessage: string | null };
    user: { username: string; fullName: string | null };
    originalInvcNo: number;
    refundReasonCd: string | null;
  },
): Omit<SaveSalesBody, 'tin' | 'bhfId'> {
  const cfmDt = toVsdcDateTime(invoice.confirmedAt!);
  const user = context.user.fullName || context.user.username;
  return {
    invcNo: invoice.invcNo,
    orgInvcNo: context.originalInvcNo,
    custTin: invoice.custTin,
    prcOrdCd: invoice.purchaseCode,
    custNm: invoice.custName,
    salesTyCd: SALES_TYPE_CODES[invoice.salesType],
    rcptTyCd: 'R',
    pmtTyCd: invoice.paymentTypeCd ?? '01',
    salesSttsCd: '05',
    cfmDt,
    salesDt: toVsdcDate(invoice.confirmedAt!),
    stockRlsDt:
      invoice.salesType === 'NORMAL' && invoice.stockReleasedAt
        ? toVsdcDateTime(invoice.stockReleasedAt)
        : null,
    cnclReqDt: null,
    cnclDt: null,
    rfdDt: toVsdcDateTime(new Date()),
    rfdRsnCd: context.refundReasonCd,
    totItemCnt: invoice.totItemCnt,
    ...toVsdcNumbers({
      taxblAmtA: new Decimal(invoice.taxblAmtA.toString()),
      taxblAmtB: new Decimal(invoice.taxblAmtB.toString()),
      taxblAmtC: new Decimal(invoice.taxblAmtC.toString()),
      taxblAmtD: new Decimal(invoice.taxblAmtD.toString()),
      taxRtA: new Decimal(invoice.taxRtA.toString()),
      taxRtB: new Decimal(invoice.taxRtB.toString()),
      taxRtC: new Decimal(invoice.taxRtC.toString()),
      taxRtD: new Decimal(invoice.taxRtD.toString()),
      taxAmtA: new Decimal(invoice.taxAmtA.toString()),
      taxAmtB: new Decimal(invoice.taxAmtB.toString()),
      taxAmtC: new Decimal(invoice.taxAmtC.toString()),
      taxAmtD: new Decimal(invoice.taxAmtD.toString()),
      totTaxblAmt: new Decimal(invoice.totTaxblAmt.toString()),
      totTaxAmt: new Decimal(invoice.totTaxAmt.toString()),
      totAmt: new Decimal(invoice.totAmt.toString()),
    }),
    prchrAcptcYn: 'N',
    remark: invoice.remark,
    regrId: context.user.username,
    regrNm: user,
    modrId: context.user.username,
    modrNm: user,
    receipt: {
      custTin: invoice.custTin,
      custMblNo: invoice.custMobile,
      rptNo: invoice.zReportNo ?? 1,
      trdeNm: context.company.tradeName,
      adrs: context.company.addressLine1,
      topMsg: context.branch.topMessage,
      btmMsg: context.branch.bottomMessage,
      prchrAcptcYn: 'N',
    },
    itemList: [...invoice.lines]
      .sort((a, b) => a.itemSeq - b.itemSeq)
      .map((line, index) => ({
        itemSeq: index + 1,
        itemCd: line.itemCd,
        itemClsCd: line.itemClsCd,
        itemNm: line.itemName,
        bcd: line.barcode,
        pkgUnitCd: line.pkgUnitCd,
        pkg: Number(line.pkg.toString()),
        qtyUnitCd: line.qtyUnitCd,
        qty: Number(line.qty.toString()),
        prc: Number(d2(line.unitPrice)),
        splyAmt: Number(d2(line.supplyAmt)),
        dcRt: Number(line.discountRate.toString()),
        dcAmt: Number(d2(line.discountAmt)),
        isrccCd: null,
        isrccNm: null,
        isrcRt: null,
        isrcAmt: null,
        taxTyCd: line.taxTyCd,
        taxblAmt: Number(d2(line.taxableAmt)),
        taxAmt: Number(d2(line.taxAmt)),
        totAmt: Number(d2(line.totalAmt)),
      })),
  };
}

/* ---------- Receipt ---------- */

export type ReceiptContext = Awaited<ReturnType<typeof loadReceiptContext>>;

export async function loadReceiptContext(
  db: Prisma.TransactionClient,
  invoice: { companyId: string; branchId: string; deviceId: string },
) {
  const [company, branch, device, rates, paymentCodes, settings] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: invoice.companyId } }),
    db.branch.findUniqueOrThrow({ where: { id: invoice.branchId } }),
    db.device.findUniqueOrThrow({ where: { id: invoice.deviceId } }),
    db.taxRate.findMany({ orderBy: { sortOrder: 'asc' } }),
    db.code.findMany({ where: { cls: CODE_CLASSES.PAYMENT_METHOD } }),
    getSettings({ companyId: invoice.companyId }),
  ]);
  return { company, branch, device, rates, paymentCodes, settings };
}

/** Short tax designation printed on items and totals: "A-EX" for the exempt type, else the letter. */
function rateShortName(rate: { code: string; name: string; rate: Prisma.Decimal }): string {
  if (new Decimal(rate.rate.toString()).greaterThan(0)) return `${rate.rate.toFixed(2)}%`;
  return rate.code === 'A' ? 'EX' : '';
}

/**
 * Address lines of the receipt header. RRA #33 wants at least three lines of name and address; a company with a
 * single address line gets the place of sale (the branch's sector and district, else its location or name).
 */
export function receiptAddress(
  company: { addressLine1: string; addressLine2: string | null; addressLine3: string | null },
  branch: { name: string; sector: string | null; district: string | null; location: string | null },
): string[] {
  const second = company.addressLine2?.trim();
  const third = company.addressLine3?.trim();
  const place = [branch.sector, branch.district].filter(Boolean).join(', ') || branch.location?.trim() || branch.name;
  return [company.addressLine1, second || (third ? '' : place), third ?? ''];
}

/** The receipt exactly as printed and journaled, from the stored invoice and its stored signature. */
export function buildReceiptInput(
  invoice: InvoiceWithLines,
  signature: Prisma.InvoiceSignatureGetPayload<object>,
  context: ReceiptContext,
): ReceiptInput {
  const label = receiptLabel(invoice.salesType, invoice.receiptType);
  const rateByCode = new Map(context.rates.map((rate) => [rate.code, rate]));
  const itemLabel = (code: string) =>
    code === 'A' &&
    rateByCode.get('A') &&
    new Decimal(rateByCode.get('A')!.rate.toString()).isZero()
      ? 'A-EX'
      : code;
  const paymentName = (cd: string) =>
    context.paymentCodes.find((code) => code.cd === cd)?.name ?? cd;
  const d = (value: Prisma.Decimal) => value.toString();
  return {
    label,
    company: {
      tradeName: context.company.tradeName,
      legalName: context.company.legalName,
      address: receiptAddress(context.company, context.branch),
      tin: requireTin(context.company.tin),
      phone: context.company.phone,
      email: context.company.email,
      logoUrl: context.company.logoUrl,
    },
    branch: { topMessage: context.branch.topMessage, bottomMessage: context.branch.bottomMessage },
    client: { tin: invoice.custTin, name: invoice.custName, mobile: invoice.custMobile },
    wholesale: {
      purchaseCode: invoice.purchaseCode,
      dueDate: invoice.dueDate ? toKigaliIsoDate(invoice.dueDate) : null,
      paymentTermDays: invoice.dueDate
        ? Math.round((invoice.dueDate.getTime() - invoice.salesDate.getTime()) / 86_400_000)
        : null,
    },
    lines: [...invoice.lines]
      .sort((a, b) => a.itemSeq - b.itemSeq)
      .map((line, _index) => ({
        name: line.itemName,
        itemCd: line.itemCd,
        unitPrice: d(line.unitPrice),
        qty: d(line.qty),
        total: d(line.totalAmt),
        supplyAmt: d(line.supplyAmt),
        discountRate: d(line.discountRate),
        taxLabel: itemLabel(line.taxTyCd),
      })),
    totals: {
      taxblAmtA: new Decimal(d(invoice.taxblAmtA)),
      taxblAmtB: new Decimal(d(invoice.taxblAmtB)),
      taxblAmtC: new Decimal(d(invoice.taxblAmtC)),
      taxblAmtD: new Decimal(d(invoice.taxblAmtD)),
      taxRtA: new Decimal(d(invoice.taxRtA)),
      taxRtB: new Decimal(d(invoice.taxRtB)),
      taxRtC: new Decimal(d(invoice.taxRtC)),
      taxRtD: new Decimal(d(invoice.taxRtD)),
      taxAmtA: new Decimal(d(invoice.taxAmtA)),
      taxAmtB: new Decimal(d(invoice.taxAmtB)),
      taxAmtC: new Decimal(d(invoice.taxAmtC)),
      taxAmtD: new Decimal(d(invoice.taxAmtD)),
      totTaxblAmt: new Decimal(d(invoice.totTaxblAmt)),
      totTaxAmt: new Decimal(d(invoice.totTaxAmt)),
      totAmt: new Decimal(d(invoice.totAmt)),
    },
    activeRates: context.rates
      .filter((rate) => rate.active)
      .map((rate) => ({ code: rate.code, name: rateShortName(rate), rate: d(rate.rate) })),
    payments: invoice.payments.map((payment) => ({
      label: paymentName(payment.methodCd),
      amount: d(payment.amount),
    })),
    sdc: {
      date: signature.vsdcIssuedAt,
      sdcId: signature.sdcId,
      rcptNo: signature.rcptNo,
      totRcptNo: signature.totRcptNo,
      internalData: signature.internalData,
      signature: signature.receiptSign,
      qr: signature.qrPayload,
    },
    cis: {
      receiptNo: invoice.invcNo,
      date: invoice.confirmedAt!,
      mrc: signature.mrcNo,
      version: `${config.CIS_NAME} ${context.settings.softwareVersion}`,
    },
    width: context.settings.receiptWidth === 58 ? 40 : 48,
  };
}

/* ---------- Create (two transactions) ---------- */

export async function nextSaleInvcNo(
  tx: Prisma.TransactionClient,
  deviceId: string,
): Promise<number> {
  const [row] = await tx.$queryRaw<{ lastSaleInvcNo: number }[]>`
    UPDATE "Device" SET "lastSaleInvcNo" = "lastSaleInvcNo" + 1 WHERE "id" = ${deviceId}::uuid RETURNING "lastSaleInvcNo"`;
  if (!row) throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
  return row.lastSaleInvcNo;
}

async function markFailed(
  invoiceId: string,
  resultCd: string | null,
  resultMsg: string,
  convertedProformaId?: string,
) {
  // CMSR-33: the VSDC refuses to issue numbers because of the 24-hour offline limit: stop all receipts until RRA answers.
  if (isOfflineLimitCode(resultCd)) {
    const row = await prisma.salesInvoice.findUnique({ where: { id: invoiceId }, select: { deviceId: true } });
    if (row) await blockSales(row.deviceId);
  }
  // The key is released so the same cart can be sent again (as a new invoice) once fixed.
  await prisma.$transaction(async (tx) => {
    await tx.salesInvoice.update({
      where: { id: invoiceId },
      data: {
        status: 'FAILED',
        rraResultCd: resultCd,
        rraResultMsg: resultMsg?.slice(0, 500),
        idempotencyKey: null,
      },
    });
    // CMSR-40: a manager override used by an invoice that was not signed works again (until it expires).
    await releaseOverrideOfInvoice(tx, invoiceId);
    // CMSR-55: a sales order whose invoice failed to sign goes back to CONFIRMED so it can be invoiced again.
    await tx.salesOrder.updateMany({
      where: { invoiceId, status: 'INVOICED' },
      data: { status: 'CONFIRMED', invoiceId: null },
    });
    if (convertedProformaId) {
      await tx.proformaMeta.updateMany({
        where: {
          invoiceId: convertedProformaId,
          status: 'CONVERTED',
          convertedInvoiceId: invoiceId,
        },
        data: { status: 'OPEN', convertedInvoiceId: null },
      });
    }
  });
}

/** saveSales got no answer: keep the invoice (number, request and key) so it is re-sent, never re-numbered. */
async function markUnanswered(invoiceId: string): Promise<void> {
  await prisma.salesInvoice.update({ where: { id: invoiceId }, data: { vsdcUnansweredAt: new Date() } });
}

function unansweredError(invoiceId: string, what: 'sale' | 'refund'): AppError {
  return new AppError(
    503,
    'VSDC_NO_ANSWER',
    `The VSDC did not answer, so it is not known whether the ${what} was signed. Nothing was printed. Send it again (same request) to finish it: it keeps its number and will not be signed twice.`,
    { invoiceId, retryable: true },
  );
}

/**
 * Receipts are signed in counter order (AGENTS §5.13): while one of the device's receipts got no answer
 * from the VSDC, no new receipt may be numbered on that device.
 */
/**
 * The OPEN cash shift of the device, locked for the duration of Tx A (CMSR-68). The lock makes close()
 * wait for this receipt, so a shift cannot close between the payment and its invoice. With
 * REQUIRE_OPEN_SHIFT on, a sale that lost its shift to a concurrent close is refused with 423.
 */
async function currentShiftId(tx: Prisma.TransactionClient, ctx: SaleContext): Promise<string | null> {
  const shift = await tx.cashShift.findFirst({
    where: {
      ...(ctx.shiftId ? { id: ctx.shiftId } : {}),
      deviceId: ctx.deviceId,
      branchId: ctx.branchId,
      companyId: ctx.companyId,
      status: 'OPEN',
    },
    select: { id: true },
    orderBy: { openedAt: 'desc' },
  });
  if (!shift) {
    if (config.REQUIRE_OPEN_SHIFT) {
      throw new AppError(423, 'SHIFT_REQUIRED', 'Open a cash shift before issuing a receipt');
    }
    return null;
  }
  await tx.$queryRaw`SELECT "id" FROM "CashShift" WHERE "id" = ${shift.id}::uuid FOR SHARE`;
  return shift.id;
}

async function assertNoUnansweredReceipt(tx: Prisma.TransactionClient, deviceId: string): Promise<void> {
  const waiting = await tx.salesInvoice.findFirst({
    where: { deviceId, status: 'PENDING_SIGNATURE', vsdcUnansweredAt: { not: null } },
    orderBy: { invcNo: 'asc' },
    select: { id: true, invcNo: true },
  });
  if (waiting) {
    throw new AppError(
      409,
      'VSDC_UNCONFIRMED_RECEIPT',
      `Receipt ${waiting.invcNo} is still waiting for the VSDC's answer. Send it again, or wait for the automatic retry, before issuing a new receipt.`,
      { invoiceId: waiting.id, invcNo: waiting.invcNo },
    );
  }
}

/** Re-sends an unanswered invoice's stored saveSales request exactly as it was. */
async function resendStored(invoiceId: string): Promise<VsdcResponse<SaveSalesResponse>> {
  const invoice = await prisma.salesInvoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: { vsdcRequest: true, deviceId: true, branchId: true },
  });
  const [device, branch] = await Promise.all([
    prisma.device.findUniqueOrThrow({ where: { id: invoice.deviceId }, select: { id: true, vsdcBaseUrl: true } }),
    prisma.branch.findUniqueOrThrow({ where: { id: invoice.branchId }, select: { bhfId: true, company: { select: { tin: true } } } }),
  ]);
  return clientFor({
    id: device.id,
    vsdcBaseUrl: device.vsdcBaseUrl,
    tin: requireTin(branch.company.tin),
    bhfId: branch.bhfId,
  }).call<SaveSalesResponse>(SAVE_SALES_PATH, invoice.vsdcRequest as Record<string, unknown>);
}

/**
 * Finishes an unanswered invoice by re-sending its stored request: 000 → stored and completed (the VSDC
 * answers a request it already signed with the same signature, see docs/dev/vsdc-simulator.md); any other
 * result → FAILED; still no answer → stays unanswered.
 */
async function recoverUnanswered(
  invoiceId: string,
  ctx: SaleContext,
  change: Decimal,
  kind: 'sale' | 'refund',
  convertedProformaId?: string,
): Promise<CreatedSaleDto> {
  let response: VsdcResponse<SaveSalesResponse>;
  try {
    response = await resendStored(invoiceId);
  } catch (error) {
    if (error instanceof VsdcUnavailableError) {
      await markUnanswered(invoiceId);
      throw unansweredError(invoiceId, kind);
    }
    throw error;
  }
  if (!isVsdcSuccess(response.resultCd) || response.resultCd !== '000' || !response.data) {
    await markFailed(invoiceId, response.resultCd, response.resultMsg, convertedProformaId);
    const mapped = vsdcResultError(response.resultCd, response.resultMsg);
    throw new AppError(mapped.status, mapped.code, mapped.message, { ...(mapped.details as object), invoiceId });
  }
  await prisma.salesInvoice.update({
    where: { id: invoiceId },
    data: { vsdcResponse: response as unknown as Prisma.InputJsonValue, vsdcUnansweredAt: null },
  });
  if (kind === 'refund') {
    const invoice = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { totAmt: true } });
    return completeSignedInvoiceNR(invoiceId, response, ctx, new Decimal(invoice.totAmt.toString()));
  }
  return completeSignedInvoice(invoiceId, response, ctx, change);
}

/**
 * Worker step: re-sends every unanswered receipt, oldest number first per device, and stops at a device
 * whose VSDC still does not answer (counter order). Returns how many were finished or failed.
 */
export async function reconcileUnansweredReceipts(): Promise<{ finished: number; failed: number; waiting: number }> {
  const pending = await prisma.salesInvoice.findMany({
    where: { status: 'PENDING_SIGNATURE', vsdcUnansweredAt: { not: null }, vsdcRequest: { not: Prisma.DbNull } },
    orderBy: [{ deviceId: 'asc' }, { invcNo: 'asc' }],
    select: { id: true, deviceId: true, companyId: true, branchId: true, issuedById: true, receiptType: true, convertedProforma: { select: { invoiceId: true } } },
  });
  const blocked = new Set<string>();
  const result = { finished: 0, failed: 0, waiting: 0 };
  for (const invoice of pending) {
    if (blocked.has(invoice.deviceId)) {
      result.waiting += 1;
      continue;
    }
    const ctx: SaleContext = { userId: invoice.issuedById, companyId: invoice.companyId, branchId: invoice.branchId, deviceId: invoice.deviceId, canOverridePrice: false };
    try {
      await recoverUnanswered(invoice.id, ctx, new Decimal(0), invoice.receiptType === 'REFUND' ? 'refund' : 'sale', invoice.convertedProforma?.invoiceId);
      result.finished += 1;
    } catch (error) {
      if (error instanceof AppError && error.code === 'VSDC_NO_ANSWER') {
        blocked.add(invoice.deviceId);
        result.waiting += 1;
      } else {
        result.failed += 1;
        logger.warn({ err: error, invoiceId: invoice.id }, 'unanswered receipt could not be finished');
      }
    }
  }
  return result;
}

export function publishApproved(event: InvoiceApprovedEvent) {
  // The management dashboard of this branch is stale now (CMSR-79).
  void invalidateOverview(event.branchId);
  try {
    void getRedis()
      .publish(INVOICES.channel, JSON.stringify(event))
      .catch((error: unknown) => logger.warn({ err: error }, 'invoice.approved not published'));
  } catch (error) {
    logger.warn({ err: error }, 'invoice.approved not published');
  }
}

/** Change of a cart: what the buyer gave above the total (only cash can exceed it). */
function changeOf(input: CreateSale, totAmt: Decimal): Decimal {
  const paid = input.payments.reduce((sum, payment) => sum.plus(payment.amount), new Decimal(0));
  const excess = paid.minus(totAmt.toString());
  return excess.greaterThan(0) ? excess : new Decimal(0);
}

/**
 * Credit-limit check of a credit sale (CMSR-40). Runs in Tx A with the customer row locked, so two credit sales
 * of the same customer cannot both pass. outstanding + this credit must stay within the customer's limit; a limit
 * of 0 means no credit at all. Above it the sale needs a manager's single-use override token (POST /auth/override).
 * Returns the consumed override (to link it to the invoice) or null when no override was needed.
 */
async function enforceCreditLimit(
  tx: Prisma.TransactionClient,
  ctx: SaleContext,
  cart: PricedCart,
  overrideToken: string | undefined,
): Promise<{ id: string; limit: string; outstanding: string; creditAmount: string } | null> {
  const customerId = cart.client.customerId;
  if (!customerId) return null; // priceCart already refused credit without a registered customer
  await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${customerId}::uuid FOR UPDATE`;
  const customer = await tx.customer.findFirstOrThrow({
    where: { id: customerId, companyId: ctx.companyId },
    select: { creditLimit: true },
  });
  const limit = new Decimal(customer.creditLimit.toString());
  const outstanding = new Decimal((await outstandingBalance(tx, customerId, ctx.companyId)).toString());
  const credit = cart.creditAmount;
  if (limit.greaterThan(0) && outstanding.plus(credit).lessThanOrEqualTo(limit)) return null;

  const details = {
    customerId,
    limit: d2(limit),
    outstanding: d2(outstanding),
    creditAmount: d2(credit),
    available: d2(Decimal.max(limit.minus(outstanding), 0)),
    noCredit: limit.lessThanOrEqualTo(0),
  };
  if (!overrideToken) {
    throw new AppError(
      422,
      'CREDIT_LIMIT_EXCEEDED',
      details.noCredit
        ? 'This customer is not allowed to buy on credit (credit limit 0). A manager can override.'
        : `This credit sale goes over the credit limit: ${details.available} RWF of credit is still available. A manager can override.`,
      details,
    );
  }
  const id = await consumeOverride(tx, overrideToken, { companyId: ctx.companyId, customerId });
  return { id, limit: details.limit, outstanding: details.outstanding, creditAmount: details.creditAmount };
}

/**
 * Everything Tx B needs that could fail is checked in Tx A, before signing: once the VSDC has signed,
 * finishing the sale must not depend on data that might be missing.
 */
async function preflight(
  tx: Prisma.TransactionClient,
  ctx: SaleContext,
  cart: PricedCart,
  options: { validateStockMovement: boolean },
) {
  if (
    options.validateStockMovement &&
    cart.lines.some((line) => line.item.itemTyCd !== 'SERVICE')
  ) {
    await codes.assertValid(CODE_CLASSES.STOCK_IO_TYPE, '11', 'sarTyCd', tx);
  }
  const company = await tx.company.findUniqueOrThrow({
    where: { id: ctx.companyId },
    select: { tin: true, tradeName: true, addressLine1: true },
  });
  if (!/^\d{9}$/.test(company.tin ?? '') || !company.tradeName.trim() || !company.addressLine1.trim()) {
    throw new AppError(
      422,
      'COMPANY_RECEIPT_DATA_MISSING',
      'The company TIN, trade name and address are needed on every receipt. Complete them in Settings.',
    );
  }
}

/* ---------- Save Sale (two transactions) ---------- */

export async function createSale(
  input: CreateSale,
  ctx: SaleContext,
  idempotencyKey: string,
): Promise<CreatedSaleDto> {
  return createSaleWithType(input, ctx, idempotencyKey, 'NORMAL');
}

export async function createTrainingSale(
  input: CreateSale,
  ctx: SaleContext,
  idempotencyKey: string,
): Promise<CreatedSaleDto> {
  return createSaleWithType(input, ctx, idempotencyKey, 'TRAINING');
}

export async function createProforma(
  input: CreateProforma,
  ctx: SaleContext,
  idempotencyKey: string,
): Promise<CreatedSaleDto> {
  const { validUntil, ...saleInput } = input;
  if (validUntil < toKigaliIsoDate()) {
    throw new AppError(422, 'PROFORMA_VALIDITY_PAST', 'The proforma validity date cannot be in the past', {
      field: 'validUntil',
    });
  }
  return createSaleWithType({ ...saleInput, payments: [] }, ctx, idempotencyKey, 'PROFORMA', {
    validUntil,
  });
}

type ExpectedLinePrice = {
  itemId: string;
  unitPrice: string;
  totalAmt: string;
  discountRate: string;
  taxTyCd: string;
};

export async function createSaleFromProforma(
  input: CreateSale,
  ctx: SaleContext,
  idempotencyKey: string,
  proformaId: string,
  expectedLinePrices: ExpectedLinePrice[],
): Promise<CreatedSaleDto> {
  return createSaleWithType(input, ctx, idempotencyKey, 'NORMAL', {
    convertedProformaId: proformaId,
    expectedLinePrices,
  });
}

/** CMSR-55: a CONFIRMED sales order becomes a normal sale; the order is only marked INVOICED if the invoice is created. */
export async function createSaleFromOrder(
  input: CreateSale,
  ctx: SaleContext,
  idempotencyKey: string,
  salesOrderId: string,
): Promise<CreatedSaleDto> {
  return createSaleWithType(input, ctx, idempotencyKey, 'NORMAL', { salesOrderId });
}

async function createSaleWithType(
  input: CreateSale,
  ctx: SaleContext,
  idempotencyKey: string,
  salesType: 'NORMAL' | 'TRAINING' | 'PROFORMA',
  options: {
    validUntil?: string;
    convertedProformaId?: string;
    expectedLinePrices?: ExpectedLinePrice[];
    /** CMSR-55: the CONFIRMED sales order this sale invoices (locked and marked INVOICED in Tx A). */
    salesOrderId?: string;
  } = {},
): Promise<CreatedSaleDto> {
  if (salesType === 'PROFORMA' && !options.validUntil) {
    throw new AppError(422, 'PROFORMA_VALIDITY_REQUIRED', 'A proforma validity date is required');
  }
  const storedIdempotencyKey =
    salesType === 'TRAINING'
      ? `training-${createHash('sha256').update(`${ctx.companyId}:${idempotencyKey}`).digest('hex')}`
      : idempotencyKey;
  // A sale the VSDC already signed but whose second transaction failed: finish it, never sign again.
  // (The idempotency middleware only lets the same key through with the same body.)
  const signedBefore = await prisma.salesInvoice.findUnique({
    where: { idempotencyKey: storedIdempotencyKey },
    select: {
      id: true,
      companyId: true,
      branchId: true,
      salesType: true,
      status: true,
      vsdcResponse: true,
      vsdcUnansweredAt: true,
      totAmt: true,
    },
  });
  if (
    signedBefore &&
    signedBefore.companyId === ctx.companyId &&
    signedBefore.branchId === ctx.branchId &&
    signedBefore.salesType === salesType &&
    signedBefore.status === 'PENDING_SIGNATURE' &&
    !signedBefore.vsdcResponse &&
    signedBefore.vsdcUnansweredAt
  ) {
    logger.warn({ invoiceId: signedBefore.id }, 'Re-sending a sale the VSDC did not answer');
    return recoverUnanswered(signedBefore.id, ctx, changeOf(input, signedBefore.totAmt), 'sale', options.convertedProformaId);
  }
  if (
    signedBefore &&
    signedBefore.companyId === ctx.companyId &&
    signedBefore.branchId === ctx.branchId &&
    signedBefore.salesType === salesType &&
    signedBefore.status === 'PENDING_SIGNATURE' &&
    signedBefore.vsdcResponse
  ) {
    logger.warn({ invoiceId: signedBefore.id }, 'Finishing a sale the VSDC already signed');
    return completeSignedInvoice(
      signedBefore.id,
      signedBefore.vsdcResponse as unknown as VsdcResponse<SaveSalesResponse>,
      ctx,
      changeOf(input, signedBefore.totAmt),
    );
  }

  // ---- Tx A: validate, price, lock stock, number and store the invoice (PENDING_SIGNATURE) ----
  const draft = await prisma.$transaction(async (tx) => {
    if (options.convertedProformaId) {
      await tx.$queryRaw<{ invoiceId: string }[]>`
        SELECT "invoiceId" FROM "ProformaMeta" WHERE "invoiceId" = ${options.convertedProformaId}::uuid FOR UPDATE`;
      const meta = await tx.proformaMeta.findFirst({
        where: {
          invoiceId: options.convertedProformaId,
          companyId: ctx.companyId,
          branchId: ctx.branchId,
        },
      });
      if (!meta || meta.status !== 'OPEN') {
        throw new AppError(409, 'PROFORMA_NOT_OPEN', 'This proforma is already converted or expired');
      }
      const today = new Date(`${toKigaliIsoDate(new Date())}T00:00:00.000Z`);
      if (meta.validUntil < today) {
        throw new AppError(422, 'PROFORMA_EXPIRED', 'This proforma has expired');
      }
    }

    if (options.salesOrderId) {
      await tx.$queryRaw`SELECT "id" FROM "SalesOrder" WHERE "id" = ${options.salesOrderId}::uuid FOR UPDATE`;
      const order = await tx.salesOrder.findFirst({
        where: { id: options.salesOrderId, companyId: ctx.companyId, branchId: ctx.branchId },
        select: { status: true },
      });
      if (!order || order.status !== 'CONFIRMED') {
        throw new AppError(409, 'SALES_ORDER_NOT_CONFIRMED', 'This order is not confirmed or is already invoiced');
      }
    }

    const isFiscalSale = salesType === 'NORMAL';
    const cart = await priceCart(tx, input, ctx, {
      lock: isFiscalSale,
      requirePayment: salesType !== 'PROFORMA',
      allowCredit: salesType === 'NORMAL',
    });
    if (options.expectedLinePrices) {
      const expectedLinePrices = options.expectedLinePrices;
      const pricesMatch =
        cart.lines.length === expectedLinePrices.length &&
        cart.lines.every((line, index) => {
          const expected = expectedLinePrices[index];
          return (
            expected !== undefined &&
            line.item.id === expected.itemId &&
            line.unitPrice.equals(expected.unitPrice) &&
            line.tax.totalAmt.equals(expected.totalAmt) &&
            line.discountRate.equals(expected.discountRate) &&
            line.tax.taxTyCd === expected.taxTyCd
          );
        });
      if (!pricesMatch) {
        throw new AppError(
          409,
          'PROFORMA_PRICE_CHANGED',
          'Item prices changed after confirmation. Review the current prices before converting.',
        );
      }
    }
    await preflight(tx, ctx, cart, { validateStockMovement: isFiscalSale });
    await assertNoUnansweredReceipt(tx, ctx.deviceId);
    const creditOverride =
      isFiscalSale && cart.creditAmount.greaterThan(0)
        ? await enforceCreditLimit(tx, ctx, cart, input.overrideToken)
        : null;
    const invcNo = await nextSaleInvcNo(tx, ctx.deviceId);
    const shiftId = await currentShiftId(tx, ctx);
    const now = new Date();
    // DATE column: the Kigali calendar day at UTC midnight (Prisma stores the UTC date part).
    const salesDay = new Date(`${toKigaliIsoDate(now)}T00:00:00Z`);
    const dueDate = cart.creditAmount.greaterThan(0)
      ? new Date(salesDay.getTime() + cart.paymentTermDays * 86_400_000)
      : null;
    const largest = [...cart.payments].sort((a, b) => b.amount.comparedTo(a.amount))[0];
    const t = cart.totals;
    const invoice = await tx.salesInvoice.create({
      data: {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        deviceId: ctx.deviceId,
        warehouseId: cart.warehouseId,
        invcNo,
        zReportNo: await openZReportNo(tx, ctx.deviceId),
        salesType,
        receiptType: 'SALE',
        status: 'PENDING_SIGNATURE',
        customerId: cart.client.customerId,
        custTin: cart.client.custTin,
        custName: cart.client.custNm,
        custMobile: cart.client.custMobile,
        purchaseCode: cart.client.prcOrdCd,
        paymentTypeCd: invoicePaymentType(cart.payments, largest?.methodCd ?? null),
        salesDate: salesDay,
        dueDate,
        openBalance: d2(cart.creditAmount),
        confirmedAt: now,
        stockReleasedAt: isFiscalSale ? now : null,
        totItemCnt: cart.lines.length,
        taxblAmtA: t.taxblAmtA.toFixed(2),
        taxblAmtB: t.taxblAmtB.toFixed(2),
        taxblAmtC: t.taxblAmtC.toFixed(2),
        taxblAmtD: t.taxblAmtD.toFixed(2),
        taxRtA: t.taxRtA.toFixed(2),
        taxRtB: t.taxRtB.toFixed(2),
        taxRtC: t.taxRtC.toFixed(2),
        taxRtD: t.taxRtD.toFixed(2),
        taxAmtA: t.taxAmtA.toFixed(2),
        taxAmtB: t.taxAmtB.toFixed(2),
        taxAmtC: t.taxAmtC.toFixed(2),
        taxAmtD: t.taxAmtD.toFixed(2),
        totTaxblAmt: t.totTaxblAmt.toFixed(2),
        totTaxAmt: t.totTaxAmt.toFixed(2),
        totAmt: t.totAmt.toFixed(2),
        totDiscount: d2(cart.totDiscount),
        remark: input.remark ?? null,
        issuedById: ctx.userId,
        shiftId,
        idempotencyKey: storedIdempotencyKey,
        ...(salesType === 'PROFORMA'
          ? {
              proformaMeta: {
                create: {
                  companyId: ctx.companyId,
                  branchId: ctx.branchId,
                  validUntil: new Date(`${options.validUntil}T00:00:00.000Z`),
                },
              },
            }
          : {}),
        lines: {
          create: cart.lines.map((line, index) => ({
            itemSeq: index + 1,
            itemId: line.item.id,
            itemCd: line.item.itemCd,
            itemClsCd: line.item.itemClsCd,
            itemName: line.item.name,
            barcode: line.item.barcode,
            pkgUnitCd: line.item.pkgUnitCd,
            pkg: line.qty.toDecimalPlaces(2).toFixed(2),
            qtyUnitCd: line.item.qtyUnitCd,
            qty: line.qty.toFixed(3),
            unitPrice: d2(line.unitPrice),
            supplyAmt: d2(line.tax.supplyAmt),
            discountRate: line.discountRate.toFixed(2),
            discountAmt: d2(line.tax.discountAmt),
            taxTyCd: line.tax.taxTyCd,
            taxableAmt: d2(line.tax.taxableAmt),
            taxAmt: d2(line.tax.taxAmt),
            totalAmt: d2(line.tax.totalAmt),
            costAmt: d2(line.qty.times(line.item.costPrice.toString())),
          })),
        },
        payments: {
          create: cart.payments.map((payment) => ({
            methodCd: payment.methodCd,
            amount: d2(payment.amount),
            reference: payment.reference,
          })),
        },
      },
      include: { lines: true, payments: true },
    });
    if (creditOverride) {
      await linkOverrideToInvoice(tx, creditOverride.id, invoice.id, ctx, {
        limit: creditOverride.limit,
        outstanding: creditOverride.outstanding,
        creditAmount: creditOverride.creditAmount,
      });
    }
    if (options.salesOrderId) {
      await tx.salesOrder.update({
        where: { id: options.salesOrderId },
        data: { status: 'INVOICED', invoiceId: invoice.id },
      });
    }
    if (options.convertedProformaId) {
      await tx.proformaMeta.update({
        where: { invoiceId: options.convertedProformaId },
        data: { status: 'CONVERTED', convertedInvoiceId: invoice.id },
      });
    }
    return { invoice, change: cart.change };
  });

  // ---- Sign with the VSDC: no transaction is open here ----
  const [company, branch, user, device] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId } }),
    prisma.branch.findUniqueOrThrow({ where: { id: ctx.branchId } }),
    prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { username: true, fullName: true },
    }),
    prisma.device.findUniqueOrThrow({
      where: { id: ctx.deviceId },
      select: { id: true, vsdcBaseUrl: true },
    }),
  ]);
  const body = toSaveSalesBody(draft.invoice, { company, branch, user });
  await prisma.salesInvoice.update({
    where: { id: draft.invoice.id },
    data: { vsdcRequest: body as unknown as Prisma.InputJsonValue },
  });
  let response: VsdcResponse<SaveSalesResponse>;
  try {
    response = await clientFor({
      id: device.id,
      vsdcBaseUrl: device.vsdcBaseUrl,
      tin: requireTin(company.tin),
      bhfId: branch.bhfId,
    }).call<SaveSalesResponse>(SAVE_SALES_PATH, body as unknown as Record<string, unknown>);
  } catch (error) {
    if (error instanceof VsdcUnavailableError) {
      await markUnanswered(draft.invoice.id);
      throw unansweredError(draft.invoice.id, 'sale');
    }
    await markFailed(
      draft.invoice.id,
      null,
      error instanceof Error ? error.message : 'Signing failed',
      options.convertedProformaId,
    );
    throw error;
  }
  if (!isVsdcSuccess(response.resultCd) || response.resultCd !== '000' || !response.data) {
    await markFailed(
      draft.invoice.id,
      response.resultCd,
      response.resultMsg,
      options.convertedProformaId,
    );
    const mapped = vsdcResultError(response.resultCd, response.resultMsg);
    throw new AppError(mapped.status, mapped.code, mapped.message, {
      ...(mapped.details as object),
      invoiceId: draft.invoice.id,
    });
  }

  // The answer is stored at once: if anything below fails, the same Idempotency-Key finishes this invoice.
  await prisma.salesInvoice.update({
    where: { id: draft.invoice.id },
    data: { vsdcResponse: response as unknown as Prisma.InputJsonValue },
  });
  return completeSignedInvoice(draft.invoice.id, response, ctx, draft.change);
}

export function toDetailDto(
  invoice: Prisma.SalesInvoiceGetPayload<{
    include: { lines: true; payments: true; signature: true };
  }>,
  signature: Prisma.InvoiceSignatureGetPayload<object> | null,
  journalEntryId: string | null,
  receiptText: string | null,
  issuedBy: string,
): SalesInvoiceDetailDto {
  return {
    id: invoice.id,
    invcNo: invoice.invcNo,
    branchId: invoice.branchId,
    deviceId: invoice.deviceId,
    salesType: invoice.salesType,
    receiptType: invoice.receiptType,
    label: receiptLabel(invoice.salesType, invoice.receiptType),
    originalInvoiceId: invoice.originalInvoiceId,
    status: invoice.status,
    customerId: invoice.customerId,
    custTin: invoice.custTin,
    custName: invoice.custName,
    custMobile: invoice.custMobile,
    purchaseCode: invoice.purchaseCode,
    paymentTypeCd: invoice.paymentTypeCd,
    salesDate: toKigaliIsoDate(invoice.salesDate),
    dueDate: invoice.dueDate ? toKigaliIsoDate(invoice.dueDate) : null,
    openBalance: invoice.openBalance.toFixed(2),
    confirmedAt: invoice.confirmedAt?.toISOString() ?? null,
    totals: {
      totItemCnt: invoice.totItemCnt,
      taxblAmtA: invoice.taxblAmtA.toFixed(2),
      taxblAmtB: invoice.taxblAmtB.toFixed(2),
      taxblAmtC: invoice.taxblAmtC.toFixed(2),
      taxblAmtD: invoice.taxblAmtD.toFixed(2),
      taxRtA: invoice.taxRtA.toFixed(2),
      taxRtB: invoice.taxRtB.toFixed(2),
      taxRtC: invoice.taxRtC.toFixed(2),
      taxRtD: invoice.taxRtD.toFixed(2),
      taxAmtA: invoice.taxAmtA.toFixed(2),
      taxAmtB: invoice.taxAmtB.toFixed(2),
      taxAmtC: invoice.taxAmtC.toFixed(2),
      taxAmtD: invoice.taxAmtD.toFixed(2),
      totTaxblAmt: invoice.totTaxblAmt.toFixed(2),
      totTaxAmt: invoice.totTaxAmt.toFixed(2),
      totAmt: invoice.totAmt.toFixed(2),
      totDiscount: invoice.totDiscount.toFixed(2),
    },
    rraResultCd: invoice.rraResultCd,
    rraResultMsg: invoice.rraResultMsg,
    remark: invoice.remark,
    issuedBy,
    printedAt: invoice.printedAt?.toISOString() ?? null,
    createdAt: invoice.createdAt.toISOString(),
    lines: invoice.lines.map((line) => ({
      itemSeq: line.itemSeq,
      itemId: line.itemId,
      itemCd: line.itemCd,
      itemName: line.itemName,
      qty: line.qty.toFixed(3),
      unitPrice: line.unitPrice.toFixed(2),
      supplyAmt: line.supplyAmt.toFixed(2),
      discountRate: line.discountRate.toFixed(2),
      discountAmt: line.discountAmt.toFixed(2),
      taxTyCd: line.taxTyCd,
      taxableAmt: line.taxableAmt.toFixed(2),
      taxAmt: line.taxAmt.toFixed(2),
      totalAmt: line.totalAmt.toFixed(2),
      refundedQty: line.refundedQty.toFixed(3),
    })),
    payments: invoice.payments.map((payment) => ({
      methodCd: payment.methodCd,
      amount: payment.amount.toFixed(2),
      reference: payment.reference,
    })),
    signature: signature
      ? {
          rcptNo: signature.rcptNo,
          totRcptNo: signature.totRcptNo,
          label: signature.label,
          sdcId: signature.sdcId,
          mrcNo: signature.mrcNo,
          internalData: signature.internalData,
          receiptSign: signature.receiptSign,
          vsdcIssuedAt: signature.vsdcIssuedAt.toISOString(),
          qrPayload: signature.qrPayload,
        }
      : null,
    journalEntryId,
    receiptText,
  };
}

export async function getInvoiceDetail(
  invoiceId: string,
  ctx: { companyId: string; branchIds: string[] },
): Promise<SalesInvoiceDetailDto> {
  const invoice = await prisma.salesInvoice.findFirst({
    where: { id: invoiceId, companyId: ctx.companyId, branchId: { in: ctx.branchIds } },
    include: { lines: { orderBy: { itemSeq: 'asc' } }, payments: true, signature: true },
  });
  if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
  const [user, journalEntry] = await Promise.all([
    prisma.user.findUnique({
      where: { id: invoice.issuedById },
      select: { username: true, fullName: true },
    }),
    prisma.electronicJournal.findFirst({
      where: { invoiceId: invoice.id },
      orderBy: { id: 'desc' },
      select: { id: true, text: true },
    }),
  ]);
  return toDetailDto(
    invoice,
    invoice.signature,
    journalEntry?.id.toString() ?? null,
    journalEntry?.text ?? null,
    user?.fullName || user?.username || '',
  );
}

/** Stores costAmt = qty × unitCost on lines that moved stock (services keep their cost-price estimate). */
async function recordLineCosts(
  tx: Prisma.TransactionClient,
  lines: { id: string; qty: Prisma.Decimal }[],
  costs: (Decimal | null)[],
): Promise<void> {
  for (const [index, line] of lines.entries()) {
    const unitCost = costs[index];
    if (!unitCost) continue;
    await tx.salesInvoiceLine.update({
      where: { id: line.id },
      data: { costAmt: d2(new Decimal(line.qty.toString()).times(unitCost)) },
    });
  }
}

/* ---------- Tx B: signature + counters, APPROVED, receipt text, journal, stock out 11, accounting hook, audit. ---------- */

async function completeSignedInvoice(
  invoiceId: string,
  response: VsdcResponse<SaveSalesResponse>,
  ctx: SaleContext,
  change: Decimal,
): Promise<CreatedSaleDto> {
  let approved;
  try {
    approved = await prisma.$transaction(async (tx) => {
      const pending = await tx.salesInvoice.findUniqueOrThrow({
        where: { id: invoiceId },
        include: { lines: true, payments: true, signature: true },
      });
      const label = receiptLabel(pending.salesType, pending.receiptType);
      const { signature } = await saveFromSaveSales(tx, {
        invoiceId,
        deviceId: pending.deviceId,
        label,
        response,
        userId: ctx.userId,
      });
      if (pending.salesType === 'NORMAL') {
        // Stock out (11) before APPROVED: approved lines are locked, and each line records its cost
        // (qty × weighted average at signing, CMSR-48) for COGS and margin.
        const saleLines = [...pending.lines].sort((a, b) => a.itemSeq - b.itemSeq);
        const posted = await ledger.post(tx, {
          branchId: pending.branchId,
          deviceId: pending.deviceId,
          warehouseId: pending.warehouseId,
          sarTyCd: '11',
          registrationType: 'A',
          occurredAt: pending.confirmedAt!,
          sourceType: 'SALE',
          sourceId: pending.id,
          custTin: pending.custTin,
          custNm: pending.custName,
          userId: ctx.userId,
          allowNegative: true,
          lines: saleLines.map((line) => ({
            itemId: line.itemId,
            qty: line.qty.toString(),
            unitPrice: line.unitPrice.toString(),
          })),
        });
        await recordLineCosts(tx, saleLines, posted?.lineCosts ?? []);
      }
      const invoice = await tx.salesInvoice.update({
        where: { id: invoiceId },
        data: { status: 'APPROVED' },
        include: { lines: true, payments: true, signature: true },
      });
      const receiptContext = await loadReceiptContext(tx, invoice);
      const text = renderText(buildReceiptInput(invoice, signature, receiptContext));
      const entry = await journal.append(tx, {
        deviceId: invoice.deviceId,
        invoiceId: invoice.id,
        label,
        text,
      });
      if (invoice.salesType === 'NORMAL') {
        await accountingHook.postSale(tx, invoice.id);
      }
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'SalesInvoice',
        entityId: invoice.id,
        after: {
          invcNo: invoice.invcNo,
          label,
          totAmt: invoice.totAmt.toFixed(2),
          rcptNo: signature.rcptNo,
          totRcptNo: signature.totRcptNo,
        },
        ip: ctx.ip,
      });
      return { invoice, signature, text, journalEntryId: entry.id.toString() };
    });
  } catch (error) {
    logger.error(
      { err: error, invoiceId },
      'A signed sale could not be finished; it waits for a retry with the same Idempotency-Key',
    );
    throw new AppError(
      500,
      'SALE_NOT_COMPLETED',
      'The VSDC signed the sale but it could not be finished. Send it again (same cart) to finish it: it will not be signed twice. Nothing has been printed.',
      { invoiceId, cause: error instanceof Error ? error.message : String(error) },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: approved.invoice.issuedById },
    select: { username: true, fullName: true },
  });
  publishApproved({
    branchId: approved.invoice.branchId,
    invoiceId: approved.invoice.id,
    invcNo: approved.invoice.invcNo,
    label: receiptLabel(approved.invoice.salesType, approved.invoice.receiptType),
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
    receiptHtml: await receiptHtml(approved.text, approved.signature?.qrPayload),
    change: d2(change),
  };
}

/* ---------- Normal Refund (NR) ---------- */

export async function refundSale(
  invoiceId: string,
  ctx: SaleContext,
  idempotencyKey: string,
  lines: { lineId: string; qty: number }[],
  refundReasonCd: string,
  justification: string,
  recipientName: string,
  payments: { methodCd: string; amount: number }[],
): Promise<CreatedSaleDto> {
  return refundSaleWithType(
    invoiceId,
    ctx,
    idempotencyKey,
    lines,
    refundReasonCd,
    justification,
    recipientName,
    payments,
    'NORMAL',
  );
}

export async function refundTrainingSale(
  invoiceId: string,
  ctx: SaleContext,
  idempotencyKey: string,
  lines: { lineId: string; qty: number }[],
  refundReasonCd: string,
  justification: string,
  recipientName: string,
  payments: { methodCd: string; amount: number }[],
): Promise<CreatedSaleDto> {
  return refundSaleWithType(
    invoiceId,
    ctx,
    idempotencyKey,
    lines,
    refundReasonCd,
    justification,
    recipientName,
    payments,
    'TRAINING',
  );
}

async function refundSaleWithType(
  invoiceId: string,
  ctx: SaleContext,
  idempotencyKey: string,
  lines: { lineId: string; qty: number }[],
  refundReasonCd: string,
  justification: string,
  recipientName: string,
  payments: { methodCd: string; amount: number }[],
  salesType: 'NORMAL' | 'TRAINING',
): Promise<CreatedSaleDto> {
  const storedIdempotencyKey =
    salesType === 'NORMAL'
      ? idempotencyKey
      : `training-${createHash('sha256').update(`${ctx.companyId}:${idempotencyKey}`).digest('hex')}`;
  const signedBefore = await prisma.salesInvoice.findUnique({
    where: { idempotencyKey: storedIdempotencyKey },
    select: {
      id: true,
      companyId: true,
      branchId: true,
      salesType: true,
      receiptType: true,
      status: true,
      vsdcResponse: true,
      vsdcUnansweredAt: true,
      totAmt: true,
    },
  });
  if (
    signedBefore &&
    signedBefore.companyId === ctx.companyId &&
    signedBefore.branchId === ctx.branchId &&
    signedBefore.salesType === salesType &&
    signedBefore.receiptType === 'REFUND' &&
    signedBefore.status === 'PENDING_SIGNATURE' &&
    !signedBefore.vsdcResponse &&
    signedBefore.vsdcUnansweredAt
  ) {
    logger.warn({ invoiceId: signedBefore.id }, 'Re-sending a refund the VSDC did not answer');
    return recoverUnanswered(signedBefore.id, ctx, new Decimal(0), 'refund');
  }
  if (
    signedBefore &&
    signedBefore.companyId === ctx.companyId &&
    signedBefore.branchId === ctx.branchId &&
    signedBefore.salesType === salesType &&
    signedBefore.receiptType === 'REFUND' &&
    signedBefore.status === 'PENDING_SIGNATURE' &&
    signedBefore.vsdcResponse
  ) {
    return completeSignedInvoiceNR(
      signedBefore.id,
      signedBefore.vsdcResponse as unknown as VsdcResponse<SaveSalesResponse>,
      ctx,
      new Decimal(signedBefore.totAmt.toString()),
    );
  }

  // ---- Tx A: validate the source lines, calculate the refund, number and store it (PENDING_SIGNATURE). ----
  const draft = await prisma.$transaction(async (tx) => {
    const original = await tx.salesInvoice.findFirst({
      where: {
        id: invoiceId,
        companyId: ctx.companyId,
        branchId: ctx.branchId,
      },
      include: { lines: true, payments: true },
    });
    if (!original) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
    // One refund of an invoice at a time: the quantities already refunded below are read under this lock.
    await tx.$queryRaw`SELECT "id" FROM "SalesInvoice" WHERE "id" = ${original.id}::uuid FOR UPDATE`;

    if (original.salesType !== salesType || original.receiptType !== 'SALE') {
      throw new AppError(
        422,
        'INVALID_ORIGINAL',
        `Refund can only be issued for an approved ${salesType === 'NORMAL' ? 'Normal' : 'Training'} Sale invoice`,
        {
          field: 'invoiceId',
        },
      );
    }
    if (original.status !== 'APPROVED') {
      throw new AppError(422, 'INVALID_ORIGINAL_STATUS', 'Only approved invoices can be refunded', {
        field: 'invoiceId',
      });
    }

    // Validate refundReasonCd is in class 32 (RRA refund reasons)
    await codes.assertValid(CODE_CLASSES.REFUND_REASON, refundReasonCd, `refundReasonCd`, tx);

    // Validate justification and recipientName are provided
    if (!justification?.trim()) {
      throw new AppError(
        422,
        'JUSTIFICATION_REQUIRED',
        'Justification is required for the refund',
        {
          field: 'justification',
        },
      );
    }
    if (!recipientName?.trim()) {
      throw new AppError(
        422,
        'RECIPIENT_NAME_REQUIRED',
        'Recipient name is required for the refund',
        {
          field: 'recipientName',
        },
      );
    }

    const lineIds = lines.map((line) => line.lineId);
    if (new Set(lineIds).size !== lineIds.length) {
      throw new AppError(422, 'DUPLICATE_REFUND_LINE', 'A sale line can only appear once per refund', {
        field: 'lines',
      });
    }

    // Already refunded = refunds of this invoice that are signed or waiting for their signature; a FAILED
    // refund releases its quantity. Counted from the refund documents, so concurrent refunds (serialised by
    // the lock above) and retries always see each other.
    const priorRefundQty = new Map<string, Decimal>();
    const priorRefundLines = await tx.salesInvoiceLine.findMany({
      where: {
        invoice: {
          is: {
            originalInvoiceId: original.id,
            salesType,
            receiptType: 'REFUND',
            status: { in: ['APPROVED', 'PENDING_SIGNATURE'] },
          },
        },
      },
      select: { itemId: true, qty: true },
    });
    for (const priorLine of priorRefundLines) {
      priorRefundQty.set(
        priorLine.itemId,
        (priorRefundQty.get(priorLine.itemId) ?? new Decimal(0)).plus(priorLine.qty.toString()),
      );
    }

    const rates = {
      A: new Decimal(original.taxRtA.toString()),
      B: new Decimal(original.taxRtB.toString()),
      C: new Decimal(original.taxRtC.toString()),
      D: new Decimal(original.taxRtD.toString()),
    };
    const refundLines = lines.map((line) => {
      const originalLine = original.lines.find((l) => l.itemId === line.lineId);
      if (!originalLine) {
        throw new AppError(
          422,
          'LINE_NOT_FOUND',
          `Line item ${line.lineId} not found on original invoice`,
          {
            field: `lines.${line.lineId}.lineId`,
          },
        );
      }
      const sold = new Decimal(originalLine.qty.toString());
      const alreadyRefunded = priorRefundQty.get(originalLine.itemId) ?? new Decimal(0);
      const available = sold.minus(alreadyRefunded);
      const qty = new Decimal(line.qty);
      if (qty.greaterThan(available)) {
        throw new AppError(
          422,
          'REFUND_EXCEEDS_AVAILABLE',
          `Refund qty ${line.qty} exceeds available ${available.toString()} for item ${originalLine.itemName}`,
          { field: `lines.${line.lineId}.qty` },
        );
      }
      const tax = computeLine(
        {
          qty,
          unitPrice: new Decimal(originalLine.unitPrice.toString()),
          discountRate: new Decimal(originalLine.discountRate.toString()),
          taxTyCd: originalLine.taxTyCd,
        },
        rates,
      );
      return { originalLine, qty, tax };
    });
    const totals = computeTotals(
      refundLines.map((line) => line.tax),
      rates,
    );
    const refundTotal = new Decimal(totals.totAmt.toString());
    const totDiscount = refundLines.reduce(
      (sum, line) => sum.plus(line.tax.discountAmt),
      new Decimal(0),
    );

    // Validate payments Σ = refund total
    const paymentsSum = payments.reduce(
      (sum, payment) => sum.plus(new Decimal(payment.amount)),
      new Decimal(0),
    );
    if (paymentsSum.lessThan(refundTotal)) {
      throw new AppError(
        422,
        'PAYMENT_TOO_LOW',
        `${d2(refundTotal.minus(paymentsSum))} RWF still to pay`,
        { field: 'payments' },
      );
    }
    if (paymentsSum.greaterThan(refundTotal)) {
      // Only cash may exceed; for refunds we typically require exact match
      const cashPayments = payments.filter((p) => p.methodCd === '01');
      const nonCashExcess = paymentsSum
        .minus(refundTotal)
        .minus(cashPayments.reduce((sum, a) => sum.plus(a.amount), new Decimal(0)));
      if (nonCashExcess.greaterThan(0)) {
        throw new AppError(422, 'PAYMENT_TOO_HIGH', 'Only cash can exceed the refund total', {
          field: 'payments',
        });
      }
    }

    for (const [index, payment] of payments.entries())
      await codes.assertValid(CODE_CLASSES.PAYMENT_METHOD, payment.methodCd, `payments.${index}.methodCd`, tx);
    const largestPayment = [...payments].sort((a, b) => b.amount - a.amount)[0];

    // Generate a new invoice number for the refund (never past a receipt the VSDC did not answer).
    await assertNoUnansweredReceipt(tx, ctx.deviceId);
    const invcNo = await nextSaleInvcNo(tx, ctx.deviceId);
    const shiftId = await currentShiftId(tx, ctx);
    const now = new Date();

    // Create the refund invoice (PENDING_SIGNATURE) with receiptType REFUND and originalInvoiceId.
    const invoice = await tx.salesInvoice.create({
      data: {
        companyId: ctx.companyId,
        branchId: ctx.branchId,
        deviceId: ctx.deviceId,
        warehouseId: original.warehouseId,
        invcNo,
        zReportNo: await openZReportNo(tx, ctx.deviceId),
        salesType,
        receiptType: 'REFUND',
        status: 'PENDING_SIGNATURE',
        customerId: original.customerId,
        custTin: original.custTin,
        custName: original.custName,
        custMobile: original.custMobile,
        purchaseCode: original.purchaseCode,
        paymentTypeCd: invoicePaymentType(payments, largestPayment?.methodCd ?? null),
        salesDate: new Date(`${toKigaliIsoDate(now)}T00:00:00Z`),
        confirmedAt: now,
        stockReleasedAt: salesType === 'NORMAL' ? now : null,
        refundReasonCd,
        originalInvoiceId: original.id,
        totItemCnt: refundLines.length,
        taxblAmtA: d2(totals.taxblAmtA),
        taxblAmtB: d2(totals.taxblAmtB),
        taxblAmtC: d2(totals.taxblAmtC),
        taxblAmtD: d2(totals.taxblAmtD),
        taxRtA: d2(totals.taxRtA),
        taxRtB: d2(totals.taxRtB),
        taxRtC: d2(totals.taxRtC),
        taxRtD: d2(totals.taxRtD),
        taxAmtA: d2(totals.taxAmtA),
        taxAmtB: d2(totals.taxAmtB),
        taxAmtC: d2(totals.taxAmtC),
        taxAmtD: d2(totals.taxAmtD),
        totTaxblAmt: d2(totals.totTaxblAmt),
        totTaxAmt: d2(totals.totTaxAmt),
        totAmt: refundTotal.toFixed(2),
        totDiscount: d2(totDiscount),
        remark: null,
        issuedById: ctx.userId,
        shiftId,
        idempotencyKey: storedIdempotencyKey,
        lines: {
          create: refundLines.map((line, index) => {
            const originalLine = line.originalLine;
            return {
              itemSeq: index + 1,
              itemId: originalLine.itemId,
              itemCd: originalLine.itemCd,
              itemClsCd: originalLine.itemClsCd,
              itemName: originalLine.itemName,
              barcode: originalLine.barcode,
              pkgUnitCd: originalLine.pkgUnitCd,
              pkg: new Decimal(originalLine.pkg.toString())
                .times(line.qty)
                .div(originalLine.qty.toString())
                .toFixed(2),
              qtyUnitCd: originalLine.qtyUnitCd,
              qty: line.qty.toFixed(3),
              unitPrice: originalLine.unitPrice,
              supplyAmt: d2(line.tax.supplyAmt),
              discountRate: originalLine.discountRate,
              discountAmt: d2(line.tax.discountAmt),
              taxTyCd: originalLine.taxTyCd,
              taxableAmt: d2(line.tax.taxableAmt),
              taxAmt: d2(line.tax.taxAmt),
              totalAmt: d2(line.tax.totalAmt),
              costAmt: new Decimal(originalLine.costAmt.toString())
                .times(line.qty)
                .div(originalLine.qty.toString())
                .toFixed(2),
              refundedQty: '0',
            };
          }),
        },
        payments: {
          create: payments.map((payment) => ({
            methodCd: payment.methodCd,
            amount: sharedMoney(new Decimal(payment.amount)),
            reference: null,
          })),
        },
      },
      include: { lines: true, payments: true },
    });

    if (salesType === 'NORMAL') {
      await tx.refundLog.create({
        data: {
          companyId: ctx.companyId,
          invoiceId: invoice.id,
          justification: justification.trim(),
          recipientName: recipientName.trim(),
          approvedById: ctx.userId,
        },
      });
    }

    return { invoice, original, refundTotal };
  });

  // ---- Sign with the VSDC: no transaction is open here ----
  const [company, branch, user, device] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId } }),
    prisma.branch.findUniqueOrThrow({ where: { id: ctx.branchId } }),
    prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { username: true, fullName: true },
    }),
    prisma.device.findUniqueOrThrow({
      where: { id: ctx.deviceId },
      select: { id: true, vsdcBaseUrl: true },
    }),
  ]);

  const body = toSaveSalesBodyNR(draft.invoice, {
    company,
    branch,
    user,
    originalInvcNo: draft.original.invcNo,
    refundReasonCd: draft.invoice.refundReasonCd,
  });
  await prisma.salesInvoice.update({
    where: { id: draft.invoice.id },
    data: { vsdcRequest: body as unknown as Prisma.InputJsonValue },
  });
  let response: VsdcResponse<SaveSalesResponse>;
  try {
    response = await clientFor({
      id: device.id,
      vsdcBaseUrl: device.vsdcBaseUrl,
      tin: requireTin(company.tin),
      bhfId: branch.bhfId,
    }).call<SaveSalesResponse>(SAVE_SALES_PATH, body as unknown as Record<string, unknown>);
  } catch (error) {
    if (error instanceof VsdcUnavailableError) {
      await markUnanswered(draft.invoice.id);
      throw unansweredError(draft.invoice.id, 'refund');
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

  // The answer is stored at once: if anything below fails, the same Idempotency-Key finishes this invoice.
  await prisma.salesInvoice.update({
    where: { id: draft.invoice.id },
    data: { vsdcResponse: response as unknown as Prisma.InputJsonValue },
  });
  return completeSignedInvoiceNR(draft.invoice.id, response, ctx, draft.refundTotal);
}

/* ---------- Tx B: complete NR refund ---------- */

async function completeSignedInvoiceNR(
  invoiceId: string,
  response: VsdcResponse<SaveSalesResponse>,
  ctx: SaleContext,
  refundTotal: Decimal,
): Promise<CreatedSaleDto> {
  let approved;
  try {
    approved = await prisma.$transaction(async (tx) => {
      const pending = await tx.salesInvoice.findUniqueOrThrow({
        where: { id: invoiceId },
        include: { lines: true, payments: true, signature: true },
      });
      const label = receiptLabel(pending.salesType, pending.receiptType);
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

      if (invoice.salesType === 'NORMAL' && invoice.originalInvoiceId) {
        // CMSR-55: refunding a credit sale cancels what the customer still owes, up to the open balance
        // (openBalance is the only column of an approved invoice that may change).
        const source = await tx.salesInvoice.findUnique({
          where: { id: invoice.originalInvoiceId },
          select: { openBalance: true },
        });
        if (source && source.openBalance.greaterThan(0)) {
          const reduce = Decimal.min(source.openBalance.toString(), invoice.totAmt.toString());
          await tx.salesInvoice.update({
            where: { id: invoice.originalInvoiceId },
            data: { openBalance: source.openBalance.minus(reduce.toFixed(2)) },
          });
        }
        // Record the refunded quantity on the ORIGINAL sale's lines (the only field of an approved line
        // that may change); training originals stay untouched.
        const originalLines = await tx.salesInvoiceLine.findMany({
          where: { invoiceId: invoice.originalInvoiceId },
        });
        for (const nrLine of invoice.lines) {
          const line = originalLines.find((candidate) => candidate.itemId === nrLine.itemId);
          if (!line) continue;
          await tx.salesInvoiceLine.update({
            where: { id: line.id },
            data: {
              refundedQty: new Decimal(line.refundedQty?.toString() ?? '0')
                .plus(nrLine.qty.toString())
                .toFixed(3),
            },
          });
        }
      }

      // Build receipt context and render text (amounts printed negative for refunds)
      const receiptContext = await loadReceiptContext(tx, invoice);
      const original = invoice.originalInvoiceId
        ? await tx.salesInvoice.findFirst({
            where: {
              id: invoice.originalInvoiceId,
              companyId: invoice.companyId,
              branchId: invoice.branchId,
            },
            include: { signature: true },
          })
        : null;
      if (!original?.signature)
        throw new AppError(
          409,
          'REFUND_SOURCE_INVALID',
          'The original signed receipt is unavailable',
        );
      const text = renderText(
        buildReceiptInputNR(
          invoice,
          signature,
          receiptContext,
          `${original.signature.rcptNo}/${original.signature.totRcptNo} ${original.signature.label}`,
        ),
      );

      // Append to electronic journal
      const entry = await journal.append(tx, {
        deviceId: invoice.deviceId,
        invoiceId: invoice.id,
        label,
        text,
      });

      if (invoice.salesType === 'NORMAL') {
        await ledger.post(tx, {
          branchId: invoice.branchId,
          deviceId: invoice.deviceId,
          warehouseId: invoice.warehouseId,
          sarTyCd: '03',
          registrationType: 'A',
          occurredAt: invoice.confirmedAt!,
          sourceType: 'REFUND',
          sourceId: invoice.id,
          custTin: invoice.custTin,
          custNm: invoice.custName,
          userId: ctx.userId,
          allowNegative: true,
          // Returned goods come back at what they cost when sold (CMSR-48): the refund line's costAmt is
          // the original line's cost for the refunded quantity.
          lines: invoice.lines.map((line) => ({
            itemId: line.itemId,
            qty: line.qty.toString(),
            unitPrice: line.unitPrice.toString(),
            unitCost: new Decimal(line.costAmt.toString()).dividedBy(line.qty.toString()).toString(),
          })),
        });
        await accountingHook.postRefund(tx, invoice.id);
      }

      // Audit
      await auditService.record(tx, {
        userId: ctx.userId,
        action: 'CREATE',
        entity: 'SalesInvoice',
        entityId: invoice.id,
        after: {
          invcNo: invoice.invcNo,
          label,
          totAmt: invoice.totAmt.toFixed(2),
          rcptNo: signature.rcptNo,
          totRcptNo: signature.totRcptNo,
        },
        ip: ctx.ip,
      });

      return { invoice, signature, text, journalEntryId: entry.id.toString() };
    });
  } catch (error) {
    logger.error(
      { err: error, invoiceId },
      'A signed NR refund could not be finished; it waits for a retry with the same Idempotency-Key',
    );
    throw new AppError(
      500,
      'REFUND_NOT_COMPLETED',
      'The VSDC signed the refund but it could not be finished. Send it again (same cart) to finish it: it will not be signed twice. Nothing has been printed.',
      { invoiceId, cause: error instanceof Error ? error.message : String(error) },
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: approved.invoice.issuedById },
    select: { username: true, fullName: true },
  });

  publishApproved({
    branchId: approved.invoice.branchId,
    invoiceId: approved.invoice.id,
    invcNo: approved.invoice.invcNo,
    label: receiptLabel(approved.invoice.salesType, approved.invoice.receiptType),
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
    receiptHtml: await receiptHtml(approved.text, approved.signature?.qrPayload),
    change: d2(refundTotal.minus(approved.invoice.totAmt)), // excess if any
  };
}

/**
 * "REF. NORMAL RECEIPT#" of a refund: the SDC receipt number of the sale that was refunded. A copy of
 * a refund points at the refund, so it takes one more step back to the sale.
 */
export async function refundedSaleReference(
  db: Pick<Prisma.TransactionClient, 'salesInvoice'>,
  invoice: { originalInvoiceId: string | null; companyId: string; branchId: string },
): Promise<string | null> {
  const find = (id: string) =>
    db.salesInvoice.findFirst({
      where: { id, companyId: invoice.companyId, branchId: invoice.branchId },
      select: { receiptType: true, originalInvoiceId: true, signature: true },
    });
  let source = invoice.originalInvoiceId ? await find(invoice.originalInvoiceId) : null;
  if (source?.receiptType === 'REFUND' && source.originalInvoiceId)
    source = await find(source.originalInvoiceId);
  const signature = source?.receiptType === 'SALE' ? source.signature : null;
  return signature ? `${signature.rcptNo}/${signature.totRcptNo} ${signature.label}` : null;
}

/* ---------- Receipt input for NR ---------- */

function buildReceiptInputNR(
  invoice: InvoiceWithLines,
  signature: Prisma.InvoiceSignatureGetPayload<object>,
  context: ReceiptContext,
  refOriginalSdcReceiptNo: string,
): ReceiptInput {
  const label = receiptLabel(invoice.salesType, invoice.receiptType);
  const rateByCode = new Map(context.rates.map((rate) => [rate.code, rate]));
  const itemLabel = (code: string) =>
    code === 'A' &&
    rateByCode.get('A') &&
    new Decimal(rateByCode.get('A')!.rate.toString()).isZero()
      ? 'A-EX'
      : code;
  const paymentName = (cd: string) =>
    context.paymentCodes.find((code) => code.cd === cd)?.name ?? cd;
  const d = (value: Prisma.Decimal) => value.toString();

  return {
    label,
    company: {
      tradeName: context.company.tradeName,
      legalName: context.company.legalName,
      address: receiptAddress(context.company, context.branch),
      tin: requireTin(context.company.tin),
      phone: context.company.phone,
      email: context.company.email,
      logoUrl: context.company.logoUrl,
    },
    branch: { topMessage: context.branch.topMessage, bottomMessage: context.branch.bottomMessage },
    client: { tin: invoice.custTin, name: invoice.custName, mobile: invoice.custMobile },
    refOriginalSdcReceiptNo,
    lines: [...invoice.lines]
      .sort((a, b) => a.itemSeq - b.itemSeq)
      .map((line) => ({
        name: line.itemName,
        itemCd: line.itemCd,
        unitPrice: d(line.unitPrice),
        qty: d(line.qty),
        total: d(line.totalAmt),
        supplyAmt: d(line.supplyAmt),
        discountRate: d(line.discountRate),
        taxLabel: itemLabel(line.taxTyCd),
      })),
    totals: {
      taxblAmtA: new Decimal(d(invoice.taxblAmtA)),
      taxblAmtB: new Decimal(d(invoice.taxblAmtB)),
      taxblAmtC: new Decimal(d(invoice.taxblAmtC)),
      taxblAmtD: new Decimal(d(invoice.taxblAmtD)),
      taxRtA: new Decimal(d(invoice.taxRtA)),
      taxRtB: new Decimal(d(invoice.taxRtB)),
      taxRtC: new Decimal(d(invoice.taxRtC)),
      taxRtD: new Decimal(d(invoice.taxRtD)),
      taxAmtA: new Decimal(d(invoice.taxAmtA)),
      taxAmtB: new Decimal(d(invoice.taxAmtB)),
      taxAmtC: new Decimal(d(invoice.taxAmtC)),
      taxAmtD: new Decimal(d(invoice.taxAmtD)),
      totTaxblAmt: new Decimal(d(invoice.totTaxblAmt)),
      totTaxAmt: new Decimal(d(invoice.totTaxAmt)),
      totAmt: new Decimal(d(invoice.totAmt)),
    },
    activeRates: (context.rates || [])
      .filter((rate) => rate.active)
      .map((rate) => ({ code: rate.code, name: rateShortName(rate), rate: d(rate.rate) })),
    payments: invoice.payments.map((payment) => ({
      label: paymentName(payment.methodCd),
      amount: d(payment.amount),
    })),
    sdc: {
      date: signature.vsdcIssuedAt,
      sdcId: signature.sdcId,
      rcptNo: signature.rcptNo,
      totRcptNo: signature.totRcptNo,
      internalData: signature.internalData,
      signature: signature.receiptSign,
      qr: signature.qrPayload,
    },
    cis: {
      receiptNo: invoice.invcNo,
      date: invoice.confirmedAt!,
      mrc: signature.mrcNo,
      version: `${config.CIS_NAME} ${context.settings.softwareVersion}`,
    },
    width: context.settings.receiptWidth === 58 ? 40 : 48,
  };
}

/* ---------- Invoice template for browser printing ---------- */

/**
 * Build a ReceiptInput from an invoice ID, for use with renderInvoiceHtml
 * in browser/PDF printing (CMSR-61). This is the "first print" template.
 * Used by Print › POS › Print (browser) button.
 */
export async function invoiceTemplate(
  invoiceId: string,
  ctx: { companyId: string; branchIds: string[] },
): Promise<{ input: ReceiptInput }> {
  const invoice = await prisma.salesInvoice.findFirst({
    where: { id: invoiceId, companyId: ctx.companyId, branchId: ctx.branchIds[0] },
    include: { lines: { orderBy: { itemSeq: 'asc' } }, payments: true, signature: true },
  });
  if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
  if (invoice.status !== 'APPROVED')
    throw new AppError(
      409,
      'RECEIPT_NOT_AVAILABLE',
      'Only a signed invoice has an official receipt',
    );

  const entry = await prisma.electronicJournal.findFirst({
    where: { invoiceId: invoice.id },
    orderBy: { id: 'asc' },
    select: { text: true },
  });
  if (!entry?.text || !invoice.signature)
    throw new AppError(409, 'RECEIPT_NOT_AVAILABLE', 'The receipt has not been journaled yet');

  const receiptContext = await loadReceiptContext(prisma, {
    companyId: invoice.companyId,
    branchId: invoice.branchId,
    deviceId: invoice.deviceId,
  });

  const input = buildReceiptInput(invoice, invoice.signature, receiptContext);
  if (invoice.salesType === 'COPY') {
    const original = invoice.originalInvoiceId
      ? await prisma.salesInvoice.findFirst({
          where: {
            id: invoice.originalInvoiceId,
            companyId: invoice.companyId,
            branchId: invoice.branchId,
          },
          select: { signature: true },
        })
      : null;
    if (!original?.signature)
      throw new AppError(409, 'COPY_SOURCE_INVALID', 'The original signed receipt is unavailable');
  }
  if (invoice.receiptType === 'REFUND')
    input.refOriginalSdcReceiptNo = await refundedSaleReference(prisma, invoice);
  return { input };
}

/* ---------- Router ---------- */

/* ---------- Exported types ---------- */

/* ---------- Exported constants ---------- */
