/**
 * Downloads a file the API serves (PDF, zip) with the session token and saves it under the name of its
 * Content-Disposition header, or `fallbackName`. Throws with the API error message on failure.
 */
export declare function downloadFile(path: string, fallbackName: string): Promise<void>;
/** The signed invoice as a PDF (GET /sales/invoices/:id/receipt.pdf?format=A4|MM80). */
export declare const downloadInvoicePdf: (invoice: {
    id: string;
    label: string;
    invcNo: number;
}, format?: "A4" | "MM80") => Promise<void>;
