import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';
/**
 * Sales (CMSR-45 stock check, CMSR-39 client rules, CMSR-50 normal sale), shared by the API, the back
 * office and the POS.
 */
export const SALE_PERMISSIONS = [PERMISSIONS.SALES_CREATE];
/** Reads the shortages of an INSUFFICIENT_STOCK error's details (POS / back office messages). */
export function stockShortages(details) {
    const lines = details?.lines;
    return Array.isArray(lines) ? lines.filter((line) => typeof line === 'object' && line !== null && 'itemId' in line) : [];
}
/** "Fanta 50cl: 2 in stock, 5 asked" per shortage, quantities without trailing zeros. */
export function describeShortages(details) {
    const trim = (value) => value.replace(/\.?0+$/, '') || '0';
    return stockShortages(details).map((line) => `${line.name}: ${trim(line.available)} in stock, ${trim(line.requested)} asked`);
}
const qtyString = z.coerce
    .string()
    .trim()
    .regex(/^\d{1,10}(\.\d{1,3})?$/, 'Quantity with up to 3 decimals')
    .refine((value) => Number(value) > 0, 'Quantity must be greater than 0');
/** GET /sales/stock-check?lines=<itemId>:<qty>,…&warehouseId= (POS pre-check, nothing locked). */
export const stockCheckQuerySchema = z.object({
    warehouseId: z.preprocess((value) => (value === '' ? undefined : value), z.string().uuid().optional()),
    lines: z
        .string({ required_error: 'lines is required' })
        .transform((value, ctx) => {
        const out = [];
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
/* ---------- Client identification (CMSR-39, RRA #35, #37, Test T08) ---------- */
export const PURCHASE_CODE_PATTERN = /^[A-Za-z0-9]{6}$/;
const blankToUndefined = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
/**
 * Buyer fields of a sale (POS, back-office invoice). customerId picks a saved customer; the typed
 * fields override or complete it. Shapes only; the rules are validateSaleClient().
 */
export const saleClientSchema = z.object({
    customerId: z.preprocess(blankToUndefined, z.string().uuid('Unknown customer').optional()),
    custTin: z.preprocess(blankToUndefined, z.string().trim().max(9).optional()),
    custName: z.preprocess(blankToUndefined, z.string().trim().max(60, 'At most 60 characters').optional()),
    custMobile: z.preprocess(blankToUndefined, z.string().trim().max(20).optional()),
    purchaseCode: z.preprocess(blankToUndefined, z.string().trim().max(6, 'The purchase code has 6 characters').optional()),
});
/**
 * Client identification rules (RRA #35, #37):
 *  - a buyer TIN (from the customer or typed) must have 9 digits, and then the purchase code RRA sent
 *    the buyer is required: exactly 6 letters or digits; the buyer name is required too (custNm);
 *  - without TIN, the mobile number is required when the setting requireMobileWithoutTin is on;
 *    a mobile number, when given, must look like 07XXXXXXXX.
 * A purchase code without TIN is ignored (RRA only checks codes against a buyer TIN).
 */
export function validateSaleClient(input, customer, options) {
    const issues = [];
    const tin = (input.custTin ?? customer?.tin ?? '').trim() || null;
    const name = (input.custName ?? customer?.name ?? '').trim() || null;
    const mobile = (input.custMobile ?? customer?.mobile ?? '').trim() || null;
    const code = input.purchaseCode?.trim() || null;
    if (mobile && !/^07\d{8}$/.test(mobile))
        issues.push({ code: 'MOBILE_FORMAT', field: 'custMobile', message: 'Use a mobile number like 0788123456' });
    if (tin) {
        if (!/^\d{9}$/.test(tin))
            issues.push({ code: 'CUSTOMER_TIN_FORMAT', field: 'custTin', message: 'A TIN has 9 digits' });
        if (!name)
            issues.push({ code: 'CUSTOMER_NAME_REQUIRED', field: 'custName', message: 'Enter the buyer name for a sale with TIN' });
        if (!code)
            issues.push({ code: 'PURCHASE_CODE_REQUIRED', field: 'purchaseCode', message: 'Enter the purchase code RRA sent to the buyer' });
        else if (!PURCHASE_CODE_PATTERN.test(code))
            issues.push({ code: 'PURCHASE_CODE_FORMAT', field: 'purchaseCode', message: 'The purchase code has exactly 6 letters or digits' });
    }
    else if (!mobile && options.requireMobileWithoutTin) {
        issues.push({ code: 'MOBILE_REQUIRED', field: 'custMobile', message: 'Enter the buyer mobile number (no TIN on this sale)' });
    }
    if (issues.length > 0)
        return { ok: false, issues };
    return { ok: true, client: { custTin: tin, custNm: name, custMobile: mobile, prcOrdCd: tin ? code : null } };
}
/**
 * Form field of a client error from the API: our own rule codes (details.field) and the VSDC results
 * 881–883 (purchase code mandatory / invalid / already used) and 884 (invalid customer TIN).
 */
export function saleClientErrorField(error) {
    const details = (error.details ?? {});
    const rra = details.rraResultCd;
    if (rra === '881' || rra === '882' || rra === '883')
        return 'purchaseCode';
    if (rra === '884')
        return 'custTin';
    const field = details.field === 'prcOrdCd' ? 'purchaseCode' : details.field;
    return field === 'custTin' || field === 'custName' || field === 'purchaseCode' || field === 'custMobile' ? field : null;
}
/* ---------- Normal sale (CMSR-50, RRA #8, #14–#16, #69, Tests T06 / T07) ---------- */
export const INVOICE_STATUSES = ['DRAFT', 'PENDING_SIGNATURE', 'APPROVED', 'FAILED', 'CANCELLED', 'REFUNDED'];
export const SALES_TYPES = ['NORMAL', 'COPY', 'TRAINING', 'PROFORMA'];
export const RECEIPT_TYPES = ['SALE', 'REFUND'];
/** Who reads invoices: sellers, reports and the Auditor. */
export const INVOICE_READ_PERMISSIONS = [PERMISSIONS.SALES_CREATE, PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW];
const amount = (message) => z.coerce
    .string()
    .trim()
    .regex(/^\d{1,16}(\.\d{1,2})?$/, message);
export const saleLineSchema = z
    .object({
    itemId: z.string({ required_error: 'Choose an item' }).uuid('Choose an item'),
    qty: qtyString,
    /** VAT-inclusive unit price; omitted = the item price for the buyer's price group. */
    unitPrice: z.preprocess(blankToUndefined, amount('Price with up to 2 decimals').optional()),
    discountRate: z.preprocess(blankToUndefined, z.coerce.number().min(0, 'Discount 0 to 100 %').max(100, 'Discount 0 to 100 %').optional()),
})
    .strict();
export const salePaymentSchema = z
    .object({
    /** RRA payment type, code class 07 (01 cash, 02 credit, 03 cash/credit, 04 cheque, 05 card, 06 mobile money, 07 other). */
    methodCd: z.string({ required_error: 'Choose how the buyer pays' }).trim().regex(/^\d{2}$/, 'Choose how the buyer pays'),
    amount: amount('Amount with up to 2 decimals').refine((value) => Number(value) > 0, 'Amount must be greater than 0'),
    reference: z.preprocess(blankToUndefined, z.string().trim().max(50).optional()),
})
    .strict();
/** POST /sales/quote and POST /sales/invoices (header Idempotency-Key). */
export const createSaleSchema = saleClientSchema
    .extend({
    warehouseId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
    lines: z.array(saleLineSchema).min(1, 'Add at least one item').max(500, 'At most 500 lines'),
    payments: z.array(salePaymentSchema).max(10, 'At most 10 payment lines'),
    remark: z.preprocess(blankToUndefined, z.string().trim().max(400).optional()),
})
    .strict();
export const listInvoicesQuerySchema = z.object({
    from: z.preprocess(blankToUndefined, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
    to: z.preprocess(blankToUndefined, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
    status: z.preprocess(blankToUndefined, z.enum(INVOICE_STATUSES).optional()),
    label: z.preprocess(blankToUndefined, z.enum(['NS', 'NR', 'CS', 'CR', 'TS', 'TR', 'PS']).optional()),
    customerId: z.preprocess(blankToUndefined, z.string().uuid().optional()),
    q: z.preprocess(blankToUndefined, z.string().trim().max(60).optional()),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
/** Receipt label of a sales / receipt type pair (AGENTS §5.2). */
export function receiptLabel(salesType, receiptType) {
    const first = { NORMAL: 'N', COPY: 'C', TRAINING: 'T', PROFORMA: 'P' }[salesType];
    return `${first}${receiptType === 'SALE' ? 'S' : 'R'}`;
}
/** socket.io event to the branch room once an invoice is signed and journaled. */
export const INVOICES = { channel: 'invoice.approved', event: 'invoice.approved' };
//# sourceMappingURL=sales.js.map