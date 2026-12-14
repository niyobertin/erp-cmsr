// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomerDto } from '@cmsr/shared';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const downloadFile = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../../lib/download.js', () => ({ downloadFile, downloadInvoicePdf: vi.fn() }));

const { StatementDrawer } = await import('./StatementDrawer.js');

const customer = { id: 'cust-1', custNo: '000000007', name: 'Big Buyer Ltd' } as CustomerDto;
const statement = {
  customer: { id: 'cust-1', custNo: '000000007', name: 'Big Buyer Ltd', tin: null, paymentTermDays: 30, creditLimit: '100000.00' },
  company: { tradeName: 'Demo Shop', tin: '999991130', address: 'KN 5 St.' },
  from: '2026-09-15',
  to: '2026-12-14',
  openingBalance: '5000.00',
  lines: [
    { date: '2026-12-01', kind: 'INVOICE', reference: 'NS 12', invoiceId: 'a', description: 'Credit sale', debit: '20000.00', credit: '0.00', balance: '25000.00' },
    { date: '2026-12-03', kind: 'REFUND', reference: 'NR 15', invoiceId: 'b', description: 'Refund of NS 12', debit: '0.00', credit: '10000.00', balance: '15000.00' },
  ],
  totalDebit: '20000.00',
  totalCredit: '10000.00',
  closingBalance: '15000.00',
};
const credit = { customerId: 'cust-1', limit: '100000.00', outstanding: '15000.00', available: '85000.00', paymentTermDays: 30 };

function renderDrawer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <StatementDrawer customer={customer} onClose={() => undefined} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  downloadFile.mockReset();
  downloadFile.mockResolvedValue(undefined);
  apiGet.mockImplementation(async (path: string) => {
    if (path.includes('/credit')) return credit;
    if (path.includes('/statement')) return statement;
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Customer statement (CMSR-40)', () => {
  it('shows the credit card and the running balance with opening and closing balance', async () => {
    renderDrawer();
    expect(await screen.findByText('NS 12')).toBeTruthy();
    expect(screen.getByText('NR 15')).toBeTruthy();
    expect(screen.getByText('Refund of NS 12')).toBeTruthy();
    // Credit card: limit, outstanding and available.
    expect(await screen.findByText('85,000.00')).toBeTruthy();
    expect(screen.getAllByText('100,000.00').length).toBeGreaterThan(0);
    // Opening 5,000.00, running 25,000.00 then 15,000.00, closing 15,000.00.
    expect(screen.getByText('5,000.00')).toBeTruthy();
    expect(screen.getByText('25,000.00')).toBeTruthy();
    expect(screen.getAllByText('15,000.00').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Opening balance')).toBeTruthy();
    expect(screen.getByText('Closing balance')).toBeTruthy();
  });

  it('asks the API for the chosen period and downloads the PDF for it', async () => {
    renderDrawer();
    await screen.findByText('NS 12');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('from=2026-11-01'))).toBe(true));
    // The button is disabled while the new period loads.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1));
    const [path, name] = downloadFile.mock.calls[0] as [string, string];
    expect(path).toMatch(/^\/api\/v1\/customers\/cust-1\/statement\.pdf\?from=2026-11-01&to=\d{4}-\d{2}-\d{2}$/);
    expect(name).toBe('statement-000000007.pdf');
  });

  it('says so when the period has no credit documents', async () => {
    apiGet.mockImplementation(async (path: string) => (path.includes('/credit') ? credit : { ...statement, lines: [], totalDebit: '0.00', totalCredit: '0.00', closingBalance: '5000.00' }));
    renderDrawer();
    expect(await screen.findByText('No credit documents in this period.')).toBeTruthy();
  });
});
