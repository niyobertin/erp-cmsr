import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';
/**
 * Receipt printing (CMSR-61, RRA #17, #18, #46, #49, #52, Test T18).
 *
 * The original receipt prints once: the API writes the journaled text to a raw network printer
 * (ESC/POS), or marks a browser print as the first print. Every later reprint is a CS/CR copy signed by
 * the VSDC (step 37). Printers are branch data and are deactivated, never deleted.
 */
export const PRINTER_READ_PERMISSIONS = [
    PERMISSIONS.SETTINGS_MANAGE,
    PERMISSIONS.AUDIT_VIEW,
];
export const PRINTER_MANAGE_PERMISSIONS = [PERMISSIONS.SETTINGS_MANAGE];
/** The seller prints the receipt of the sale they just made; copies need sales.copy (step 37). */
export const PRINT_PERMISSIONS = [PERMISSIONS.SALES_CREATE];
export const printerWidthSchema = z.union([z.literal(58), z.literal(80)]);
/** Hostname or IP address only: no scheme, path or port (the port is its own field). */
export const printerHostSchema = z
    .string({ required_error: 'Printer address is required' })
    .trim()
    .min(1, 'Printer address is required')
    .max(255)
    .regex(/^(?=.*[A-Za-z0-9])[A-Za-z0-9.:_-]+$/, 'Use a hostname or IP address, e.g. 192.168.1.50 or printer.local');
export const createPrinterSchema = z
    .object({
    name: z
        .string({ required_error: 'Printer name is required' })
        .trim()
        .min(1, 'Printer name is required')
        .max(60),
    host: printerHostSchema,
    port: z.coerce
        .number()
        .int('Port must be a whole number')
        .min(1, 'Port 1–65535')
        .max(65535, 'Port 1–65535')
        .default(9100),
    width: printerWidthSchema.default(80),
    isDefault: z.boolean().default(false),
})
    .strict();
export const updatePrinterSchema = createPrinterSchema
    .extend({ active: z.boolean() })
    .partial()
    .refine((value) => Object.keys(value).length > 0, 'Give at least one field to change');
export const setPrinterActiveSchema = z.object({ active: z.boolean() }).strict();
export const listPrintersQuerySchema = z.object({
    includeInactive: z
        .enum(['true', 'false'])
        .optional()
        .transform((value) => value === 'true'),
});
/** Paper of the printed invoice document (CMSR-61): A4 sheet or 80 mm narrow roll. */
export const PRINT_FORMATS = ['A4', 'MM80'];
export const printFormatSchema = z.enum(PRINT_FORMATS);
/** POST /sales/invoices/:id/print. NETWORK writes ESC/POS bytes; BROWSER marks the first print. */
export const printInvoiceSchema = z
    .object({
    printerId: z.preprocess((value) => (value === '' ? undefined : value), z.string().uuid().optional()),
    transport: z.enum(['NETWORK', 'BROWSER']).default('NETWORK'),
    /** Paper of a BROWSER print; NETWORK always prints the journaled 80 mm receipt text. */
    format: printFormatSchema.default('MM80'),
})
    .strict();
/** GET /sales/invoices/:id/receipt.pdf?format=A4|MM80. */
export const invoicePdfQuerySchema = z.object({ format: printFormatSchema.default('A4') });
/** Columns of a receipt text: 48 when a line is wider than a 58 mm roll (40), otherwise 40. */
export function receiptColumns(text) {
    return text.split('\n').some((line) => line.replace(/\r$/, '').length > 40) ? 48 : 40;
}
/** A printer of this paper width prints at most this many characters (ESC/POS font A on 80 mm, B on 58 mm). */
export function printerColumns(width) {
    return width === 58 ? 40 : 48;
}
//# sourceMappingURL=printers.js.map