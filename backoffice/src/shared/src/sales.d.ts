import { z } from 'zod';
/**
 * Sales (CMSR-45 stock check, CMSR-39 client rules, CMSR-50 normal sale), shared by the API, the back
 * office and the POS.
 */
export declare const SALE_PERMISSIONS: readonly ["sales.create"];
/** One shortage in INSUFFICIENT_STOCK details (`details.lines`). Quantities as 3-decimal strings. */
export type StockShortageDto = {
    itemId: string;
    itemCd: string;
    name: string;
    requested: string;
    available: string;
};
/** Reads the shortages of an INSUFFICIENT_STOCK error's details (POS / back office messages). */
export declare function stockShortages(details: unknown): StockShortageDto[];
/** "Fanta 50cl: 2 in stock, 5 asked" per shortage, quantities without trailing zeros. */
export declare function describeShortages(details: unknown): string[];
/** GET /sales/stock-check?lines=<itemId>:<qty>,…&warehouseId= (POS pre-check, nothing locked). */
export declare const stockCheckQuerySchema: z.ZodObject<{
    warehouseId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    lines: z.ZodEffects<z.ZodString, {
        itemId: string;
        qty: string;
    }[], string>;
}, "strip", z.ZodTypeAny, {
    lines: {
        itemId: string;
        qty: string;
    }[];
    warehouseId?: string | undefined;
}, {
    lines: string;
    warehouseId?: unknown;
}>;
export type StockCheckQuery = z.output<typeof stockCheckQuerySchema>;
export type StockCheckLineDto = StockShortageDto & {
    service: boolean;
    sufficient: boolean;
};
export type StockCheckDto = {
    ok: boolean;
    warehouseId: string;
    lines: StockCheckLineDto[];
};
export declare const PURCHASE_CODE_PATTERN: RegExp;
/**
 * Buyer fields of a sale (POS, back-office invoice). customerId picks a saved customer; the typed
 * fields override or complete it. Shapes only; the rules are validateSaleClient().
 */
export declare const saleClientSchema: z.ZodObject<{
    customerId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    custTin: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    custName: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    custMobile: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    purchaseCode: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strip", z.ZodTypeAny, {
    custTin?: string | undefined;
    customerId?: string | undefined;
    custName?: string | undefined;
    custMobile?: string | undefined;
    purchaseCode?: string | undefined;
}, {
    custTin?: unknown;
    customerId?: unknown;
    custName?: unknown;
    custMobile?: unknown;
    purchaseCode?: unknown;
}>;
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
    code: 'CUSTOMER_TIN_FORMAT' | 'CUSTOMER_NAME_REQUIRED' | 'PURCHASE_CODE_REQUIRED' | 'PURCHASE_CODE_FORMAT' | 'MOBILE_REQUIRED' | 'MOBILE_FORMAT';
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
export declare function validateSaleClient(input: SaleClient, customer: {
    tin: string | null;
    name: string;
    mobile: string | null;
} | null, options: {
    requireMobileWithoutTin: boolean;
}): {
    ok: true;
    client: NormalizedSaleClient;
} | {
    ok: false;
    issues: SaleClientIssue[];
};
/**
 * Form field of a client error from the API: our own rule codes (details.field) and the VSDC results
 * 881–883 (purchase code mandatory / invalid / already used) and 884 (invalid customer TIN).
 */
export declare function saleClientErrorField(error: {
    code?: string;
    details?: unknown;
}): SaleClientIssue['field'] | null;
export declare const INVOICE_STATUSES: readonly ["DRAFT", "PENDING_SIGNATURE", "APPROVED", "FAILED", "CANCELLED", "REFUNDED"];
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
export declare const SALES_TYPES: readonly ["NORMAL", "COPY", "TRAINING", "PROFORMA"];
export type SalesType = (typeof SALES_TYPES)[number];
export declare const RECEIPT_TYPES: readonly ["SALE", "REFUND"];
export type ReceiptType = (typeof RECEIPT_TYPES)[number];
/** Who reads invoices: sellers, reports and the Auditor. */
export declare const INVOICE_READ_PERMISSIONS: readonly ["sales.create", "reports.all", "audit.view"];
export declare const saleLineSchema: z.ZodObject<{
    itemId: z.ZodString;
    qty: z.ZodEffects<z.ZodString, string, string>;
    /** VAT-inclusive unit price; omitted = the item price for the buyer's price group. */
    unitPrice: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    discountRate: z.ZodEffects<z.ZodOptional<z.ZodNumber>, number | undefined, unknown>;
}, "strict", z.ZodTypeAny, {
    qty: string;
    itemId: string;
    unitPrice?: string | undefined;
    discountRate?: number | undefined;
}, {
    qty: string;
    itemId: string;
    unitPrice?: unknown;
    discountRate?: unknown;
}>;
export type SaleLineInput = z.input<typeof saleLineSchema>;
export declare const salePaymentSchema: z.ZodObject<{
    /** RRA payment type, code class 07 (01 cash, 02 credit, 03 cash/credit, 04 cheque, 05 card, 06 mobile money, 07 other). */
    methodCd: z.ZodString;
    amount: z.ZodEffects<z.ZodString, string, string>;
    reference: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strict", z.ZodTypeAny, {
    methodCd: string;
    amount: string;
    reference?: string | undefined;
}, {
    methodCd: string;
    amount: string;
    reference?: unknown;
}>;
export type SalePaymentInput = z.input<typeof salePaymentSchema>;
/** POST /sales/quote and POST /sales/invoices (header Idempotency-Key). */
export declare const createSaleSchema: z.ZodObject<{
    customerId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    custTin: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    custName: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    custMobile: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    purchaseCode: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
} & {
    warehouseId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    lines: z.ZodArray<z.ZodObject<{
        itemId: z.ZodString;
        qty: z.ZodEffects<z.ZodString, string, string>;
        /** VAT-inclusive unit price; omitted = the item price for the buyer's price group. */
        unitPrice: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
        discountRate: z.ZodEffects<z.ZodOptional<z.ZodNumber>, number | undefined, unknown>;
    }, "strict", z.ZodTypeAny, {
        qty: string;
        itemId: string;
        unitPrice?: string | undefined;
        discountRate?: number | undefined;
    }, {
        qty: string;
        itemId: string;
        unitPrice?: unknown;
        discountRate?: unknown;
    }>, "many">;
    payments: z.ZodArray<z.ZodObject<{
        /** RRA payment type, code class 07 (01 cash, 02 credit, 03 cash/credit, 04 cheque, 05 card, 06 mobile money, 07 other). */
        methodCd: z.ZodString;
        amount: z.ZodEffects<z.ZodString, string, string>;
        reference: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    }, "strict", z.ZodTypeAny, {
        methodCd: string;
        amount: string;
        reference?: string | undefined;
    }, {
        methodCd: string;
        amount: string;
        reference?: unknown;
    }>, "many">;
    remark: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
}, "strict", z.ZodTypeAny, {
    lines: {
        qty: string;
        itemId: string;
        unitPrice?: string | undefined;
        discountRate?: number | undefined;
    }[];
    payments: {
        methodCd: string;
        amount: string;
        reference?: string | undefined;
    }[];
    custTin?: string | undefined;
    customerId?: string | undefined;
    warehouseId?: string | undefined;
    custName?: string | undefined;
    custMobile?: string | undefined;
    purchaseCode?: string | undefined;
    remark?: string | undefined;
}, {
    lines: {
        qty: string;
        itemId: string;
        unitPrice?: unknown;
        discountRate?: unknown;
    }[];
    payments: {
        methodCd: string;
        amount: string;
        reference?: unknown;
    }[];
    custTin?: unknown;
    customerId?: unknown;
    warehouseId?: unknown;
    custName?: unknown;
    custMobile?: unknown;
    purchaseCode?: unknown;
    remark?: unknown;
}>;
export type CreateSaleInput = z.input<typeof createSaleSchema>;
export type CreateSale = z.output<typeof createSaleSchema>;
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
export type InvoicePaymentDto = {
    methodCd: string;
    amount: string;
    reference: string | null;
};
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
    status: InvoiceStatus;
    customerId: string | null;
    custTin: string | null;
    custName: string | null;
    custMobile: string | null;
    purchaseCode: string | null;
    paymentTypeCd: string | null;
    salesDate: string;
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
/** 201 of POST /sales/invoices: the signed invoice and its receipt, printable at once. */
export type CreatedSaleDto = {
    invoice: SalesInvoiceDetailDto;
    receiptText: string;
    receiptHtml: string;
    change: string;
};
export declare const listInvoicesQuerySchema: z.ZodObject<{
    from: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    to: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    status: z.ZodEffects<z.ZodOptional<z.ZodEnum<["DRAFT", "PENDING_SIGNATURE", "APPROVED", "FAILED", "CANCELLED", "REFUNDED"]>>, "FAILED" | "DRAFT" | "PENDING_SIGNATURE" | "APPROVED" | "CANCELLED" | "REFUNDED" | undefined, unknown>;
    label: z.ZodEffects<z.ZodOptional<z.ZodEnum<["NS", "NR", "CS", "CR", "TS", "TR", "PS"]>>, "NS" | "NR" | "CS" | "CR" | "TS" | "TR" | "PS" | undefined, unknown>;
    customerId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    q: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    page: z.ZodDefault<z.ZodNumber>;
    pageSize: z.ZodDefault<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    page: number;
    pageSize: number;
    from?: string | undefined;
    to?: string | undefined;
    status?: "FAILED" | "DRAFT" | "PENDING_SIGNATURE" | "APPROVED" | "CANCELLED" | "REFUNDED" | undefined;
    q?: string | undefined;
    label?: "NS" | "NR" | "CS" | "CR" | "TS" | "TR" | "PS" | undefined;
    customerId?: string | undefined;
}, {
    page?: number | undefined;
    from?: unknown;
    to?: unknown;
    status?: unknown;
    pageSize?: number | undefined;
    q?: unknown;
    label?: unknown;
    customerId?: unknown;
}>;
export type ListInvoicesQuery = z.output<typeof listInvoicesQuerySchema>;
export type SalesInvoiceListDto = {
    data: SalesInvoiceDto[];
    page: number;
    pageSize: number;
    total: number;
};
/** Input for POST /sales/invoices/:id/refund (CMSR-51). */
export type RefundSaleInput = {
    lines: {
        lineId: string;
        qty: number;
    }[];
    refundReasonCd: string;
    justification: string;
    recipientName: string;
    payments: {
        methodCd: string;
        amount: number;
    }[];
};
/** Receipt label of a sales / receipt type pair (AGENTS §5.2). */
export declare function receiptLabel(salesType: SalesType, receiptType: ReceiptType): 'NS' | 'NR' | 'CS' | 'CR' | 'TS' | 'TR' | 'PS';
/** socket.io event to the branch room once an invoice is signed and journaled. */
export declare const INVOICES: {
    readonly channel: "invoice.approved";
    readonly event: "invoice.approved";
};
export type InvoiceApprovedEvent = {
    branchId: string;
    invoiceId: string;
    invcNo: number;
    label: string;
    totAmt: string;
};
