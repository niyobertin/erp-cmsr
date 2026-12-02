import { toQrDataUrl } from '@cmsr/receipt-renderer';

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Printable HTML of a journaled receipt (CMSR-50, CMSR-61): the exact text in monospace, with the QR
 * code drawn where the text has its "[QR]" line. Used by the POS after signing and by the browser
 * print fallback of the printing service.
 */
export async function receiptHtml(text: string, qrPayload: string | null): Promise<string> {
  const qr = qrPayload ? await toQrDataUrl(qrPayload, { size: 180 }) : null;
  const body = text
    .split('\n')
    .map((line) => (line.trim() === '[QR]' && qr ? `<img src="${qr}" alt="QR" style="display:block;margin:4px auto;width:140px;height:140px">` : escapeHtml(line) || '&nbsp;'))
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Receipt</title><style>@page{margin:4mm}body{margin:0;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace}pre{margin:0;white-space:pre}</style></head><body><pre>${body}</pre></body></html>`;
}
