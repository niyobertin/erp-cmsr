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
] as const;
export const PRINTER_MANAGE_PERMISSIONS = [PERMISSIONS.SETTINGS_MANAGE] as const;
/** Sellers print the original; sales.copy operators print VSDC-signed copies (step 37). */
export const PRINT_PERMISSIONS = [PERMISSIONS.SALES_CREATE, PERMISSIONS.SALES_COPY] as const;

export const printerWidthSchema = z.union([z.literal(58), z.literal(80)]);
export type PrinterWidth = z.output<typeof printerWidthSchema>;

/** Hostname or IP address only: no scheme, path or port (the port is its own field). */
export const printerHostSchema = z
  .string({ required_error: 'Printer address is required' })
  .trim()
  .min(1, 'Printer address is required')
  .max(255)
  .regex(
    /^(?=.*[A-Za-z0-9])[A-Za-z0-9.:_-]+$/,
    'Use a hostname or IP address, e.g. 192.168.1.50 or printer.local',
  );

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
export type CreatePrinterInput = z.input<typeof createPrinterSchema>;
export type CreatePrinter = z.output<typeof createPrinterSchema>;

export const updatePrinterSchema = createPrinterSchema
  .extend({ active: z.boolean() })
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'Give at least one field to change');
export type UpdatePrinterInput = z.input<typeof updatePrinterSchema>;

export const setPrinterActiveSchema = z.object({ active: z.boolean() }).strict();
export type SetPrinterActiveInput = z.output<typeof setPrinterActiveSchema>;

export const listPrintersQuerySchema = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type ListPrintersQuery = z.output<typeof listPrintersQuerySchema>;

/** Paper of the printed invoice document (CMSR-61): A4 sheet or 80 mm narrow roll. */
export const PRINT_FORMATS = ['A4', 'MM80'] as const;
export type PrintFormat = (typeof PRINT_FORMATS)[number];
export const printFormatSchema = z.enum(PRINT_FORMATS);

/** POST /sales/invoices/:id/print. NETWORK writes ESC/POS bytes; BROWSER marks the first print. */
export const printInvoiceSchema = z
  .object({
    printerId: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().uuid().optional(),
    ),
    transport: z.enum(['NETWORK', 'BROWSER']).default('NETWORK'),
    /** Paper of a BROWSER print; NETWORK always prints the journaled 80 mm receipt text. */
    format: printFormatSchema.default('MM80'),
  })
  .strict();
export type PrintInvoiceInput = z.output<typeof printInvoiceSchema>;

/** GET /sales/invoices/:id/receipt.pdf?format=A4|MM80. */
export const invoicePdfQuerySchema = z.object({ format: printFormatSchema.default('A4') });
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

export type PrintInvoiceResultDto =
  | { transport: 'NETWORK'; printedAt: string; printer: { id: string; name: string } }
  | {
      transport: 'BROWSER';
      printedAt: string;
      printer: null;
      format: PrintFormat;
      receiptHtml: string;
    };

/** Columns of a receipt text: 48 when a line is wider than a 58 mm roll (40), otherwise 40. */
export function receiptColumns(text: string): 40 | 48 {
  return text.split('\n').some((line) => line.replace(/\r$/, '').length > 40) ? 48 : 40;
}

/** A printer of this paper width prints at most this many characters (ESC/POS font A on 80 mm, B on 58 mm). */
export function printerColumns(width: PrinterWidth): 40 | 48 {
  return width === 58 ? 40 : 48;
}
