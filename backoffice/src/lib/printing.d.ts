import { type PrintFormat, type PrintInvoiceResultDto } from '@cmsr/shared';
/**
 * First print of an original receipt (CMSR-61). The server writes ESC/POS bytes to the branch's
 * printer; `BROWSER` prints the A4 or 80 mm invoice template through the browser. The original prints
 * once: a second attempt answers 409 ALREADY_PRINTED and reprints are CS/CR copies (step 37).
 */
export declare function printInvoiceReceipt(invoiceId: string, input?: {
    printerId?: string;
    transport?: 'NETWORK' | 'BROWSER';
    format?: PrintFormat;
}): Promise<PrintInvoiceResultDto>;
/** True when no printer is configured for the branch, so the caller may fall back to a browser print. */
export declare function isPrinterNotConfigured(caught: unknown): boolean;
/** True when the original receipt was already printed (reprints are copies, step 37). */
export declare function isAlreadyPrinted(caught: unknown): boolean;
/**
 * Prints the receipt HTML from the browser (USB / OS printers). Used only as the fallback when the
 * branch has no network printer, and only through the print endpoint, which marks the first print.
 */
export declare function printReceiptInBrowser(html: string): Promise<void>;
/**
 * First print of the original in the chosen paper: an 80 mm receipt goes to the branch printer as
 * ESC/POS bytes (falling back to the browser when no printer is configured), an A4 sheet prints
 * through the browser's print dialog. Throws ApiClientError when the API refuses (already printed,
 * no receipt) so the caller can explain it.
 */
export declare function printInvoiceInFormat(invoiceId: string, format: PrintFormat): Promise<{
    transport: 'NETWORK';
    printer: string;
} | {
    transport: 'BROWSER';
}>;
