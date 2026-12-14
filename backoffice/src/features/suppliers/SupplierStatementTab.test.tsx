// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn(), postWithHeaders: vi.fn(), patch: vi.fn(), put: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../../lib/download.js', () => ({ downloadFile, downloadInvoicePdf: vi.fn() }));

const { SupplierStatementTab } = await import('./SupplierStatementTab.js');

const SUPPLIER = '00000000-0000-4000-8000-0000000000d1';
const statement = {
  supplier: { id: SUPPLIER, name: 'Sugar Supplier Ltd', tin: null, paymentTermDays: 30 },
  company: { tradeName: 'Demo Shop', tin: '999991130', address: 'KN 5 St.' },
  from: '2026-09-15',
  to: '2026-12-14',
  openingBalance: '0.00',
  lines: [
    { date: '2026-12-01', kind: 'PURCHASE', reference: 'PO 2', documentId: 'a', description: 'Purchase on credit', purchased: '10000.00', reduced: '0.00', balance: '10000.00' },
    { date: '2026-12-02', kind: 'RETURN', reference: 'PR 4', documentId: 'b', description: 'Return of PO 2', purchased: '0.00', reduced: '3000.00', balance: '7000.00' },
    { date: '2026-12-03', kind: 'PAYMENT', reference: 'PAY 1', documentId: null, description: 'Payment made', purchased: '0.00', reduced: '4000.00', balance: '3000.00' },
  ],
  totalPurchased: '10000.00',
  totalReduced: '7000.00',
  closingBalance: '3000.00',
};

function renderTab(permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <SupplierStatementTab supplierId={SUPPLIER} />
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  downloadFile.mockReset();
  downloadFile.mockResolvedValue(undefined);
  apiGet.mockImplementation(async (path: string) => {
    if (path.endsWith('/balance')) return { supplierId: SUPPLIER, owed: '3000.00', advance: '0.00', balance: '3000.00' };
    if (path.includes('/statement')) return statement;
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Supplier statement (CMSR-42)', () => {
  it('shows the balance due and the running balance of purchases, returns and payments', async () => {
    renderTab(['purchases.manage']);
    expect(await screen.findByText('PO 2')).toBeTruthy();
    expect(screen.getByText('PR 4')).toBeTruthy();
    expect(screen.getByText('PAY 1')).toBeTruthy();
    expect(screen.getByText('Return of PO 2')).toBeTruthy();
    // 10,000 → 7,000 → 3,000 (also the closing balance and the balance due card).
    expect(screen.getByText('7,000.00')).toBeTruthy();
    expect(screen.getAllByText('3,000.00').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('Closing balance due')).toBeTruthy();
  });

  it('downloads the PDF for the chosen period', async () => {
    renderTab(['purchases.manage']);
    await screen.findByText('PO 2');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    expect((downloadFile.mock.calls[0] as [string])[0]).toMatch(new RegExp(`^/api/v1/suppliers/${SUPPLIER}/statement\\.pdf\\?from=2026-11-01&to=\\d{4}-\\d{2}-\\d{2}$`));
  });

  it('offers Record payment only to users who may pay suppliers', async () => {
    renderTab(['purchases.manage']);
    await screen.findByText('PO 2');
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeTruthy();
    cleanup();
    renderTab(['audit.view']);
    await screen.findByText('PO 2');
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
  });
});
