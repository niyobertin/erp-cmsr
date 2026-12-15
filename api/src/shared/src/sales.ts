import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

/**
 * Sales (CMSR-45 stock check, CMSR-39 client rules, CMSR-50 normal sale), shared by the API, the back
 * office and the POS.
 */

export const SALE_PERMISSIONS = [PERMISSIONS.SALES_CREATE] as const;

/** RRA payment type 02 (code class 07): the part of a sale the customer pays later (CMSR-55, RRA #18). */
export const CREDIT_METHOD_CD = '02';

/* ---------- Stock check (CMSR-45, RRA #53, CIS 7.30) ---------- */

/** One shortage in INSUFFICIENT_STOCK details (`details.lines`). Quantities as 3-decimal strings. */
export type StockShortageDto = {
  itemId: string;
  itemCd: string;
  name: string;
  requested: string;
  available: string;
};

/** Reads the shortages of an INSUFFICIENT_STOCK error's details (POS / back office messages). */
export function stockShortages(details: unknown): StockShortageDto[] {
  const lines = (details as { lines?: unknown } | null | undefined)?.lines;
  return Array.isArray(lines)
    ? (lines.filter(
        (line) => typeof line === 'object' && line !== null && 'itemId' in line,
      ) as StockShortageDto[])
    : [];
}

/** "Fanta 50cl: 2 in stock, 5 asked" per shortage, quantities without trailing zeros. */
export function describeShortages(details: unknown): string[] {
  const trim = (value: string) => value.replace(/\.?0+$/, '') || '0';
  return stockShortages(details).map(
    (line) => `${line.name}: ${trim(line.available)} in stock, ${trim(line.requested)} asked`,
  );
}

const qtyString = z.coerce
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,3})?$/, 'Quantity with up to 3 decimals')
  .refine((value) => Number(value) > 0, 'Quantity must be greater than 0');

/** GET /sales/stock-check?lines=<itemId>:<qty>,…&warehouseId= (POS pre-check, nothing locked). */
export const stockCheckQuerySchema = z.object({
  warehouseId: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().uuid().optional(),
  ),
  lines: z.string({ required_error: 'lines is required' }).transform((value, ctx) => {
    const out: { itemId: string; qty: string }[] = [];
    for (const part of value.split(',').filter(Boolean)) {
      const [itemId, qty] = part.split(':');
      const parsedId = z.string().uuid().safeParse(itemId);
      const parsedQty = qtyString.safeParse(qty);
      if (!parsedId.success || !parsedQty.success) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Use itemId:qty, got "${part}"` });
        return z.NEVER;
      }
      out.push({ itemId: parsedId.data, qty: parsedQty.data });
    }
    if (out.length === 0 || out.length > 200) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Give 1 to 200 lines' });
      return z.NEVER;
    }
    return out;
  }),
});
export type StockCheckQuery = z.output<typeof stockCheckQuerySchema>;

export type StockCheckLineDto = StockShortageDto & { service: boolean; sufficient: boolean };
export type StockCheckDto = { ok: boolean; warehouseId: string; lines: StockCheckLineDto[] };

/* ---------- Client identification (CMSR-39, RRA #35, #37, Test T08) ---------- */

export const PURCHASE_CODE_PATTERN = /^[A-Za-z0-9]{6}$/;

const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

/**
 * Buyer fields of a sale (POS, back-office invoice). customerId picks a saved customer; the typed
 * fields override or complete it. Shapes only; the rules are validateSaleClient().
 */
export const saleClientSchema = z.object({
  customerId: z.preprocess(blankToUndefined, z.string().uuid('Unknown customer').optional()),
  custTin: z.preprocess(blankToUndefined, z.string().trim().max(9).optional()),
  custName: z.preprocess(
    blankToUndefined,
    z.string().trim().max(60, 'At most 60 characters').optional(),
  ),
  custMobile: z.preprocess(blankToUndefined, z.string().trim().max(20).optional()),
  purchaseCode: z.preprocess(
    blankToUndefined,
    z.string().trim().max(6, 'The purchase code has 6 characters').optional(),
  ),
});
export type SaleClientInput = z.input<typeof saleClientSchema>;
export type SaleClient = z.output<typeof saleClientSchema>;

/** The buyer as it goes to the VSDC (custTin / custNm / prcOrdCd) and onto the receipt. */
export type NormalizedSaleClient = {
  custTin: string | null;
  custNm: string | null;
  custMobile: string | null;
  prcOrdCd: string | null;
};

export type SaleClientIssue = {
  code:
    | 'CUSTOMER_TIN_FORMAT'
    | 'CUSTOMER_NAME_REQUIRED'
    | 'PURCHASE_CODE_REQUIRED'
    | 'PURCHASE_CODE_FORMAT'
    | 'MOBILE_REQUIRED'
    | 'MOBILE_FORMAT';
  field: 'custTin' | 'custName' | 'purchaseCode' | 'custMobile';
  message: string;
};

/**
 * Client identification rules (RRA #35, #37):
 *  - a buyer TIN (from the customer or typed) must have 9 digits, and then the purchase code RRA sent
 *    the buyer is required: exactly 6 letters or digits; the buyer name is required too (custNm);
 *  - without TIN, the mobile number is required when the setting requireMobileWithoutTin is on;
 *    a mobile number, when given, must look like 07XXXXXXXX.
 * A purchase code without TIN is ignored (RRA only checks codes against a buyer TIN).
 */
export function validateSaleClient(
  input: SaleClient,
  customer: { tin: string | null; name: string; mobile: string | null } | null,
  options: { requireMobileWithoutTin: boolean },
): { ok: true; client: NormalizedSaleClient } | { ok: false; issues: SaleClientIssue[] } {
  const issues: SaleClientIssue[] = [];
  const tin = (input.custTin ?? customer?.tin ?? '').trim() || null;
  const name = (input.custName ?? customer?.name ?? '').trim() || null;
  const mobile = (input.custMobile ?? customer?.mobile ?? '').trim() || null;
  const code = input.purchaseCode?.trim() || null;

  if (mobile && !/^07\d{8}$/.test(mobile))
    issues.push({
      code: 'MOBILE_FORMAT',
      field: 'custMobile',
      message: 'Use a mobile number like 0788123456',
    });
  if (tin) {
    if (!/^\d{9}$/.test(tin))
      issues.push({ code: 'CUSTOMER_TIN_FORMAT', field: 'custTin', message: 'A TIN has 9 digits' });
    if (!name)
      issues.push({
        code: 'CUSTOMER_NAME_REQUIRED',
        field: 'custName',
        message: 'Enter the buyer name for a sale with TIN',
      });
    if (!code)
      issues.push({
        code: 'PURCHASE_CODE_REQUIRED',
        field: 'purchaseCode',
        message: 'Enter the purchase code RRA sent to the buyer',
      });
    else if (!PURCHASE_CODE_PATTERN.test(code))
      issues.push({
        code: 'PURCHASE_CODE_FORMAT',
        field: 'purchaseCode',
        message: 'The purchase code has exactly 6 letters or digits',
      });
  } else if (!mobile && options.requireMobileWithoutTin) {
    issues.push({
      code: 'MOBILE_REQUIRED',
      field: 'custMobile',
      message: 'Enter the buyer mobile number (no TIN on this sale)',
    });
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    client: { custTin: tin, custNm: name, custMobile: mobile, prcOrdCd: tin ? code : null },
  };
}

/**
 * Form field of a client error from the API: our own rule codes (details.field) and the VSDC results
 * 881–883 (purchase code mandatory / invalid / already used) and 884 (invalid customer TIN).
 */
export function saleClientErrorField(error: {
  code?: string;
  details?: unknown;
}): SaleClientIssue['field'] | null {
  const details = (error.details ?? {}) as { field?: string; rraResultCd?: string };
  const rra = details.rraResultCd;
  if (rra === '881' || rra === '882' || rra === '883') return 'purchaseCode';
  if (rra === '884') return 'custTin';
  const field = details.field === 'prcOrdCd' ? 'purchaseCode' : details.field;
  return field === 'custTin' ||
    field === 'custName' ||
    field === 'purchaseCode' ||
    field === 'custMobile'
    ? field
    : null;
}

/* ---------- Normal sale (CMSR-50, RRA #8, #14–#16, #69, Tests T06 / T07) ---------- */

export const INVOICE_STATUSES = [
  'DRAFT',
  'PENDING_SIGNATURE',
  'APPROVED',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export const SALES_TYPES = ['NORMAL', 'COPY', 'TRAINING', 'PROFORMA'] as const;
export type SalesType = (typeof SALES_TYPES)[number];
export const RECEIPT_TYPES = ['SALE', 'REFUND'] as const;
export type ReceiptType = (typeof RECEIPT_TYPES)[number];

/** Who reads invoices: sellers, reports and the Auditor. */
export const INVOICE_READ_PERMISSIONS = [
  PERMISSIONS.SALES_CREATE,
  PERMISSIONS.REPORTS_ALL,
  PERMISSIONS.AUDIT_VIEW,
] as const;
export const COPY_READ_PERMISSIONS = [...INVOICE_READ_PERMISSIONS, PERMISSIONS.SALES_COPY] as const;

const amount = (message: string) =>
  z.coerce
    .string()
    .trim()
    .regex(/^\d{1,16}(\.\d{1,2})?$/, message);

export const saleLineSchema = z
  .object({
    itemId: z.string({ required_error: 'Choose an item' }).uuid('Choose an item'),
    qty: qtyString,
    /** VAT-inclusive unit price; omitted = the item price for the buyer's price group. */
    unitPrice: z.preprocess(blankToUndefined, amount('Price with up to 2 decimals').optional()),
    discountRate: z.preprocess(
      blankToUndefined,
      z.coerce.number().min(0, 'Discount 0 to 100 %').max(100, 'Discount 0 to 100 %').optional(),
    ),
  })
  .strict();
export type SaleLineInput = z.input<typeof saleLineSchema>;

export const salePaymentSchema = z
  .object({
    /** RRA payment type, code class 07 (01 cash, 02 credit, 03 cash/credit, 04 cheque, 05 card, 06 mobile money, 07 other). */
    methodCd: z
      .string({ required_error: 'Choose how the buyer pays' })
      .trim()
      .regex(/^\d{2}$/, 'Choose how the buyer pays'),
    amount: amount('Amount with up to 2 decimals').refine(
      (value) => Number(value) > 0,
      'Amount must be greater than 0',
    ),
    reference: z.preprocess(blankToUndefined, z.string().trim().max(50).optional()),
  })
  .strict();
export type SalePaymentInput = z.input<typeof salePaymentSchema>;

/** POST /sales/quote and POST /sales/invoices (header Idempotency-Key). */
export const createSaleSchema = saleClientSchema
  .extend({
    warehouseId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
    lines: z.array(saleLineSchema).min(1, 'Add at least one item').max(500, 'At most 500 lines'),
    payments: z.array(salePaymentSchema).max(10, 'At most 10 payment lines'),
    remark: z.preprocess(blankToUndefined, z.string().trim().max(400).optional()),
    /** CMSR-40: single-use manager override token (POST /auth/override) for a credit sale above the limit. */
    overrideToken: z.preprocess(blankToUndefined, z.string().trim().min(20).max(200).optional()),
  })
  .strict();
export type CreateSaleInput = z.input<typeof createSaleSchema>;
export type CreateSale = z.output<typeof createSaleSchema>;

const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in YYYY-MM-DD format')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Enter a valid calendar date');

/** POST /proformas: a sale cart with a validity date, but without payment collection. */
export const createProformaSchema = createSaleSchema
  .omit({ payments: true, overrideToken: true })
  .extend({ validUntil: calendarDateSchema })
  .strict();
export type CreateProforma = z.output<typeof createProformaSchema>;

export const proformaStatuses = ['OPEN', 'CONVERTED', 'EXPIRED'] as const;
export type ProformaStatus = (typeof proformaStatuses)[number];

export const listProformasQuerySchema = z.object({
  status: z.preprocess(blankToUndefined, z.enum(proformaStatuses).optional()),
  q: z.preprocess(blankToUndefined, z.string().trim().max(60).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListProformasQuery = z.output<typeof listProformasQuerySchema>;

export const emailProformaSchema = z
  .object({ to: z.string().trim().email().max(254) })
  .strict();
export type EmailProformaInput = z.output<typeof emailProformaSchema>;

export const convertProformaSchema = z
  .object({
    payments: z.array(salePaymentSchema).min(1).max(10),
    overrideToken: z.preprocess(blankToUndefined, z.string().trim().min(20).max(200).optional()),
  })
  .strict();
export type ConvertProformaInput = z.output<typeof convertProformaSchema>;

export const convertProformaQuerySchema = z.object({
  confirmPriceChanges: z.preprocess((value) => value === 'true', z.boolean().default(false)),
});
export type ConvertProformaQuery = z.output<typeof convertProformaQuerySchema>;

export type SaleLineDto = {
  itemSeq: number;
  itemId: string;
  itemCd: string;
  itemName: string;
  qty: string;
  unitPrice: string;
  supplyAmt: string;
  discountRate: string;
  discountAmt: string;
  taxTyCd: string;
  taxableAmt: string;
  taxAmt: string;
  totalAmt: string;
  /** Quantity already returned by refunds (so a refund form can cap what is left). */
  refundedQty?: string;
};

export type SaleTotalsDto = {
  totItemCnt: number;
  taxblAmtA: string;
  taxblAmtB: string;
  taxblAmtC: string;
  taxblAmtD: string;
  taxRtA: string;
  taxRtB: string;
  taxRtC: string;
  taxRtD: string;
  taxAmtA: string;
  taxAmtB: string;
  taxAmtC: string;
  taxAmtD: string;
  totTaxblAmt: string;
  totTaxAmt: string;
  totAmt: string;
  totDiscount: string;
};

/** POST /sales/quote: the priced, taxed cart (nothing saved, nothing signed). */
export type SaleQuoteDto = {
  lines: SaleLineDto[];
  totals: SaleTotalsDto;
  client: NormalizedSaleClient;
  /** Σ payments − total when cash covers more than the total; "0.00" otherwise. */
  change: string;
  paid: string;
  /** Remaining to pay, "0.00" when fully paid. */
  due: string;
};

export type InvoicePaymentDto = { methodCd: string; amount: string; reference: string | null };

export type InvoiceSignatureDto = {
  rcptNo: number;
  totRcptNo: number;
  label: string;
  sdcId: string;
  mrcNo: string;
  internalData: string | null;
  receiptSign: string | null;
  vsdcIssuedAt: string;
  qrPayload: string | null;
};

export type SalesInvoiceDto = {
  id: string;
  invcNo: number;
  branchId: string;
  deviceId: string;
  salesType: SalesType;
  receiptType: ReceiptType;
  /** Receipt label, e.g. NS. */
  label: string;
  /** Refunds (NR/TR) and copies (CS/CR): the invoice this one refers to; null otherwise. */
  originalInvoiceId: string | null;
  status: InvoiceStatus;
  customerId: string | null;
  custTin: string | null;
  custName: string | null;
  custMobile: string | null;
  purchaseCode: string | null;
  paymentTypeCd: string | null;
  salesDate: string;
  /** Credit sale (CMSR-55): salesDate + the customer's payment terms; null when nothing is on credit. */
  dueDate: string | null;
  /** What the customer still owes on this invoice ("0.00" when nothing is on credit or it is settled). */
  openBalance: string;
  confirmedAt: string | null;
  totals: SaleTotalsDto;
  rraResultCd: string | null;
  rraResultMsg: string | null;
  remark: string | null;
  issuedBy: string;
  /** CMSR-61: first print of the original receipt; null = not printed yet. */
  printedAt: string | null;
  createdAt: string;
};

export type SalesInvoiceDetailDto = SalesInvoiceDto & {
  lines: SaleLineDto[];
  payments: InvoicePaymentDto[];
  signature: InvoiceSignatureDto | null;
  journalEntryId: string | null;
  receiptText: string | null;
};

export type InvoiceCopyDto = {
  id: string;
  invcNo: number;
  label: 'CS' | 'CR';
  status: InvoiceStatus;
  createdAt: string;
  issuedBy: string;
  signature: { rcptNo: number; totRcptNo: number; label: string; sdcId: string } | null;
};

/** POST /sales/invoices/:id/copy. */
export const createInvoiceCopySchema = z.object({}).strict();

/** 201 of POST /sales/invoices: the signed invoice and its receipt, printable at once. */
export type CreatedSaleDto = {
  invoice: SalesInvoiceDetailDto;
  receiptText: string;
  receiptHtml: string;
  change: string;
};

export const listInvoicesQuerySchema = z.object({
  from: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  ),
  to: z.preprocess(
    blankToUndefined,
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  ),
  status: z.preprocess(blankToUndefined, z.enum(INVOICE_STATUSES).optional()),
  label: z.preprocess(
    blankToUndefined,
    z.enum(['NS', 'NR', 'CS', 'CR', 'TS', 'TR', 'PS']).optional(),
  ),
  customerId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
  /** CMSR-55: only invoices with a credit part. */
  creditOnly: z.preprocess((value) => value === 'true' || value === true, z.boolean().default(false)),
  /** CMSR-55: only invoices the customer still owes money on (openBalance > 0). */
  openBalance: z.preprocess((value) => value === 'true' || value === true, z.boolean().default(false)),
  q: z.preprocess(blankToUndefined, z.string().trim().max(60).optional()),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListInvoicesQuery = z.output<typeof listInvoicesQuerySchema>;
export const listTrainingInvoicesQuerySchema = listInvoicesQuerySchema.extend({
  label: z.preprocess(blankToUndefined, z.enum(['TS', 'TR']).optional()),
});
export type ListTrainingInvoicesQuery = z.output<typeof listTrainingInvoicesQuerySchema>;
export type SalesInvoiceListDto = {
  data: SalesInvoiceDto[];
  page: number;
  pageSize: number;
  total: number;
};

export type ProformaListRowDto = SalesInvoiceDto & {
  validUntil: string;
  proformaStatus: ProformaStatus;
  convertedInvoiceId: string | null;
};
export type ProformaDetailDto = SalesInvoiceDetailDto & {
  validUntil: string;
  proformaStatus: ProformaStatus;
  convertedInvoiceId: string | null;
};
export type CreatedProformaDto = Omit<CreatedSaleDto, 'invoice'> & {
  invoice: ProformaDetailDto;
};
export type ProformaListDto = {
  data: ProformaListRowDto[];
  page: number;
  pageSize: number;
  total: number;
};
export type ProformaPriceChangeDto = {
  itemId: string;
  itemName: string;
  quantity: string;
  previousUnitPrice: string;
  currentUnitPrice: string;
  previousTotal: string;
  currentTotal: string;
};

/** Input for POST /sales/invoices/:id/refund and /training/sales/invoices/:id/refund. */
export const refundSaleSchema = z
  .object({
    lines: z
      .array(z.object({ lineId: z.string().uuid(), qty: z.number().positive() }).strict())
      .min(1),
    refundReasonCd: z.string().trim().min(1),
    justification: z.string().trim().min(1),
    recipientName: z.string().trim().min(1),
    payments: z
      .array(z.object({ methodCd: z.string().regex(/^\d{2}$/), amount: z.number().positive() }).strict())
      .min(1),
  })
  .strict();
export type RefundSaleInput = z.output<typeof refundSaleSchema>;

/** Receipt label of a sales / receipt type pair (AGENTS §5.2). */
export function receiptLabel(
  salesType: SalesType,
  receiptType: ReceiptType,
): 'NS' | 'NR' | 'CS' | 'CR' | 'TS' | 'TR' | 'PS' {
  const first = { NORMAL: 'N', COPY: 'C', TRAINING: 'T', PROFORMA: 'P' }[salesType];
  return `${first}${receiptType === 'SALE' ? 'S' : 'R'}` as 'NS';
}

/** socket.io event to the branch room once an invoice is signed and journaled. */
export const INVOICES = { channel: 'invoice.approved', event: 'invoice.approved' } as const;
export type InvoiceApprovedEvent = {
  branchId: string;
  invoiceId: string;
  invcNo: number;
  label: string;
  totAmt: string;
};
