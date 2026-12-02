import { z } from 'zod';
/**
 * Receipt printing (CMSR-61, RRA #17, #18, #46, #49, #52, Test T18).
 *
 * The original receipt prints once: the API writes the journaled text to a raw network printer
 * (ESC/POS), or marks a browser print as the first print. Every later reprint is a CS/CR copy signed by
 * the VSDC (step 37). Printers are branch data and are deactivated, never deleted.
 */
export declare const PRINTER_READ_PERMISSIONS: readonly ["settings.manage", "audit.view"];
export declare const PRINTER_MANAGE_PERMISSIONS: readonly ["settings.manage"];
/** The seller prints the receipt of the sale they just made; copies need sales.copy (step 37). */
export declare const PRINT_PERMISSIONS: readonly ["sales.create"];
export declare const printerWidthSchema: z.ZodUnion<[z.ZodLiteral<58>, z.ZodLiteral<80>]>;
export type PrinterWidth = z.output<typeof printerWidthSchema>;
/** Hostname or IP address only: no scheme, path or port (the port is its own field). */
export declare const printerHostSchema: z.ZodString;
export declare const createPrinterSchema: z.ZodObject<{
    name: z.ZodString;
    host: z.ZodString;
    port: z.ZodDefault<z.ZodNumber>;
    width: z.ZodDefault<z.ZodUnion<[z.ZodLiteral<58>, z.ZodLiteral<80>]>>;
    isDefault: z.ZodDefault<z.ZodBoolean>;
}, "strict", z.ZodTypeAny, {
    width: 80 | 58;
    name: string;
    port: number;
    host: string;
    isDefault: boolean;
}, {
    name: string;
    host: string;
    width?: 80 | 58 | undefined;
    port?: number | undefined;
    isDefault?: boolean | undefined;
}>;
export type CreatePrinterInput = z.input<typeof createPrinterSchema>;
export type CreatePrinter = z.output<typeof createPrinterSchema>;
export declare const updatePrinterSchema: z.ZodEffects<z.ZodObject<{
    name: z.ZodOptional<z.ZodString>;
    host: z.ZodOptional<z.ZodString>;
    port: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    width: z.ZodOptional<z.ZodDefault<z.ZodUnion<[z.ZodLiteral<58>, z.ZodLiteral<80>]>>>;
    isDefault: z.ZodOptional<z.ZodDefault<z.ZodBoolean>>;
    active: z.ZodOptional<z.ZodBoolean>;
}, "strict", z.ZodTypeAny, {
    width?: 80 | 58 | undefined;
    name?: string | undefined;
    port?: number | undefined;
    active?: boolean | undefined;
    host?: string | undefined;
    isDefault?: boolean | undefined;
}, {
    width?: 80 | 58 | undefined;
    name?: string | undefined;
    port?: number | undefined;
    active?: boolean | undefined;
    host?: string | undefined;
    isDefault?: boolean | undefined;
}>, {
    width?: 80 | 58 | undefined;
    name?: string | undefined;
    port?: number | undefined;
    active?: boolean | undefined;
    host?: string | undefined;
    isDefault?: boolean | undefined;
}, {
    width?: 80 | 58 | undefined;
    name?: string | undefined;
    port?: number | undefined;
    active?: boolean | undefined;
    host?: string | undefined;
    isDefault?: boolean | undefined;
}>;
export type UpdatePrinterInput = z.input<typeof updatePrinterSchema>;
export declare const setPrinterActiveSchema: z.ZodObject<{
    active: z.ZodBoolean;
}, "strict", z.ZodTypeAny, {
    active: boolean;
}, {
    active: boolean;
}>;
export type SetPrinterActiveInput = z.output<typeof setPrinterActiveSchema>;
export declare const listPrintersQuerySchema: z.ZodObject<{
    includeInactive: z.ZodEffects<z.ZodOptional<z.ZodEnum<["true", "false"]>>, boolean, "true" | "false" | undefined>;
}, "strip", z.ZodTypeAny, {
    includeInactive: boolean;
}, {
    includeInactive?: "true" | "false" | undefined;
}>;
export type ListPrintersQuery = z.output<typeof listPrintersQuerySchema>;
/** Paper of the printed invoice document (CMSR-61): A4 sheet or 80 mm narrow roll. */
export declare const PRINT_FORMATS: readonly ["A4", "MM80"];
export type PrintFormat = (typeof PRINT_FORMATS)[number];
export declare const printFormatSchema: z.ZodEnum<["A4", "MM80"]>;
/** POST /sales/invoices/:id/print. NETWORK writes ESC/POS bytes; BROWSER marks the first print. */
export declare const printInvoiceSchema: z.ZodObject<{
    printerId: z.ZodEffects<z.ZodOptional<z.ZodString>, string | undefined, unknown>;
    transport: z.ZodDefault<z.ZodEnum<["NETWORK", "BROWSER"]>>;
    /** Paper of a BROWSER print; NETWORK always prints the journaled 80 mm receipt text. */
    format: z.ZodDefault<z.ZodEnum<["A4", "MM80"]>>;
}, "strict", z.ZodTypeAny, {
    transport: "NETWORK" | "BROWSER";
    format: "A4" | "MM80";
    printerId?: string | undefined;
}, {
    printerId?: unknown;
    transport?: "NETWORK" | "BROWSER" | undefined;
    format?: "A4" | "MM80" | undefined;
}>;
export type PrintInvoiceInput = z.output<typeof printInvoiceSchema>;
/** GET /sales/invoices/:id/receipt.pdf?format=A4|MM80. */
export declare const invoicePdfQuerySchema: z.ZodObject<{
    format: z.ZodDefault<z.ZodEnum<["A4", "MM80"]>>;
}, "strip", z.ZodTypeAny, {
    format: "A4" | "MM80";
}, {
    format?: "A4" | "MM80" | undefined;
}>;
export type InvoicePdfQuery = z.output<typeof invoicePdfQuerySchema>;
export type PrinterDto = {
    id: string;
    branchId: string;
    name: string;
    host: string;
    port: number;
    width: PrinterWidth;
    isDefault: boolean;
    active: boolean;
    createdAt: string;
};
export type PrintInvoiceResultDto = {
    transport: 'NETWORK';
    printedAt: string;
    printer: {
        id: string;
        name: string;
    };
} | {
    transport: 'BROWSER';
    printedAt: string;
    printer: null;
    format: PrintFormat;
    receiptHtml: string;
};
/** Columns of a receipt text: 48 when a line is wider than a 58 mm roll (40), otherwise 40. */
export declare function receiptColumns(text: string): 40 | 48;
/** A printer of this paper width prints at most this many characters (ESC/POS font A on 80 mm, B on 58 mm). */
export declare function printerColumns(width: PrinterWidth): 40 | 48;
