import { ApiClientError, type PrintFormat, type PrintInvoiceResultDto } from '@cmsr/shared';
import { api } from './api.js';

/**
 * First print of an original receipt (CMSR-61). The server writes ESC/POS bytes to the branch's
 * printer; `BROWSER` prints the A4 or 80 mm invoice template through the browser. The original prints
 * once: a second attempt answers 409 ALREADY_PRINTED and reprints are CS/CR copies (step 37).
 */
export function printInvoiceReceipt(
  invoiceId: string,
  input: { printerId?: string; transport?: 'NETWORK' | 'BROWSER'; format?: PrintFormat } = {},
): Promise<PrintInvoiceResultDto> {
  return api.post<PrintInvoiceResultDto>(`/api/v1/sales/invoices/${invoiceId}/print`, input);
}

/** True when no printer is configured for the branch, so the caller may fall back to a browser print. */
export function isPrinterNotConfigured(caught: unknown): boolean {
  return caught instanceof ApiClientError && caught.code === 'PRINTER_NOT_CONFIGURED';
}

/** True when the original receipt was already printed (reprints are copies, step 37). */
export function isAlreadyPrinted(caught: unknown): boolean {
  return caught instanceof ApiClientError && caught.code === 'ALREADY_PRINTED';
}

/**
 * Prints the receipt HTML from the browser (USB / OS printers). Used only as the fallback when the
 * branch has no network printer, and only through the print endpoint, which marks the first print.
 */
export function printReceiptInBrowser(html: string): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    Object.assign(frame.style, { position: 'fixed', width: '0', height: '0', border: '0' });
    document.body.appendChild(frame);
    const doc = frame.contentWindow!.document;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
      setTimeout(() => {
        frame.remove();
        resolve();
      }, 1000);
    }, 300);
  });
}

/**
 * First print of the original in the chosen paper: an 80 mm receipt goes to the branch printer as
 * ESC/POS bytes (falling back to the browser when no printer is configured), an A4 sheet prints
 * through the browser's print dialog. Throws ApiClientError when the API refuses (already printed,
 * no receipt) so the caller can explain it.
 */
export async function printInvoiceInFormat(
  invoiceId: string,
  format: PrintFormat,
): Promise<{ transport: 'NETWORK'; printer: string } | { transport: 'BROWSER' }> {
  try {
    const result = await printInvoiceReceipt(
      invoiceId,
      format === 'A4' ? { transport: 'BROWSER', format } : { format: 'MM80' },
    );
    if (result.transport === 'BROWSER') {
      await printReceiptInBrowser(result.receiptHtml);
      return { transport: 'BROWSER' };
    }
    return { transport: 'NETWORK', printer: result.printer.name };
  } catch (caught) {
    if (format === 'MM80' && isPrinterNotConfigured(caught)) {
      const fallback = await printInvoiceReceipt(invoiceId, {
        transport: 'BROWSER',
        format: 'MM80',
      });
      if (fallback.transport === 'BROWSER') {
        await printReceiptInBrowser(fallback.receiptHtml);
        return { transport: 'BROWSER' };
      }
    }
    throw caught;
  }
}
