import { ApiClientError } from '@cmsr/shared';
import { refreshAccessToken, session } from './api.js';

const baseUrl = import.meta.env.VITE_API_BASE_URL ?? '';

/**
 * Downloads a file the API serves (PDF, zip) with the session token and saves it under the name of its
 * Content-Disposition header, or `fallbackName`. Throws ApiClientError (message and code) on failure.
 */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const send = (token: string | null) =>
    fetch(`${baseUrl}${path}`, {
      credentials: 'include',
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(session.getBranchId() ? { 'x-branch-id': session.getBranchId()! } : {}),
      },
    });
  let response = await send(session.getAccessToken());
  if (response.status === 401) response = await send(await refreshAccessToken());
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new ApiClientError(response.status, {
      code: body?.error?.code ?? 'DOWNLOAD_FAILED',
      message: body?.error?.message ?? `Download failed (${response.status})`,
    });
  }
  const blob = await response.blob();
  const name =
    /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ??
    fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The signed invoice as a PDF (GET /sales/invoices/:id/receipt.pdf?format=A4|MM80). */
export const downloadInvoicePdf = (
  invoice: { id: string; label: string; invcNo: number },
  format: 'A4' | 'MM80' = 'A4',
) =>
  downloadFile(
    `/api/v1/sales/invoices/${invoice.id}/receipt.pdf?format=${format}`,
    `invoice-${invoice.label}-${invoice.invcNo}-${format === 'A4' ? 'A4' : '80mm'}.pdf`,
  );
