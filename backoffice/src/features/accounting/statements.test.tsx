// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, put: vi.fn(), patch: vi.fn(), postWithHeaders: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'b1' },
  refreshAccessToken: vi.fn(),
}));
vi.mock('../../lib/download.js', () => ({ downloadFile: download, downloadInvoicePdf: vi.fn() }));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ user: { branchIds: ['b1'], branches: [{ id: 'b1', name: 'Headquarter', bhfId: '00' }] }, activeBranchId: 'b1', setActiveBranchId: vi.fn() }) }));

const { TrialBalancePage, ProfitLossPage, BalanceSheetPage, PeriodsPage } = await import('./StatementsPages.js');

const scope = { branchId: 'b1', branchName: 'Headquarter', consolidated: false };
const plRow = (code: string, name: string, amount: string, compare: string | null, parentCode: string | null = null) => ({ accountId: code, code, name, parentCode, amount, compare });
const tb = (balanced: boolean) => ({
  scope, from: '2026-01-01', asOf: '2026-12-15', balanced,
  rows: [
    { accountId: 'a1', code: '1000', name: 'Cash', type: 'ASSET', opening: '0.00', debit: '5000.00', credit: '1000.00', closing: '4000.00' },
    { accountId: 'a2', code: '3000', name: 'Owner equity', type: 'EQUITY', opening: '0.00', debit: '0.00', credit: '4000.00', closing: '-4000.00' },
  ],
  totals: { opening: '0.00', debit: '5000.00', credit: '5000.00', closing: '0.00' },
});
const pl = (compare: boolean) => ({
  scope, from: '2026-12-01', to: '2026-12-15', compareFrom: compare ? '2026-11-16' : null, compareTo: compare ? '2026-11-30' : null,
  income: [plRow('4000', 'Sales', '8000.00', compare ? '5000.00' : null)],
  costOfSales: [plRow('5000', 'Cost of goods sold', '3000.00', compare ? '2000.00' : null)],
  expenses: [plRow('6000', 'Operating expenses', '1000.00', compare ? '500.00' : null), plRow('6300', 'Rent', '700.00', compare ? '0.00' : null, '6000')],
  totals: { income: '8000.00', costOfSales: '3000.00', grossProfit: '5000.00', expenses: '1700.00', netProfit: '3300.00', compare: compare ? { income: '5000.00', costOfSales: '2000.00', grossProfit: '3000.00', expenses: '500.00', netProfit: '2500.00' } : null },
});

function renderPage(node: React.ReactNode, permissions = ['accounting.manage']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <ConfirmProvider>{node}</ConfirmProvider>
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  download.mockReset();
});
afterEach(cleanup);

describe('Financial statements screens (CMSR-73)', () => {
  it('shows the trial balance with a netting-to-zero banner, asks for the active branch and exports', async () => {
    apiGet.mockResolvedValue(tb(true));
    renderPage(<TrialBalancePage />);
    expect(await screen.findByText('Owner equity')).toBeTruthy();
    expect(screen.getByText('The trial balance nets to zero: debits equal credits.')).toBeTruthy();
    expect(String(apiGet.mock.calls[0]![0])).toContain('branchId=b1');
    fireEvent.click(screen.getByRole('button', { name: /PDF/ }));
    await waitFor(() => expect(download).toHaveBeenCalledWith(expect.stringContaining('format=pdf'), 'trial-balance.pdf'));
  });

  it('warns loudly when a trial balance does not net to zero', async () => {
    apiGet.mockResolvedValue(tb(false));
    renderPage(<TrialBalancePage />);
    expect(await screen.findByText(/does not net to zero/)).toBeTruthy();
  });

  it('shows profit and loss by section with sub-accounts and the net profit', async () => {
    apiGet.mockResolvedValue(pl(false));
    renderPage(<ProfitLossPage />);
    expect(await screen.findByText('Cost of goods sold')).toBeTruthy();
    expect(screen.getByText('Gross profit')).toBeTruthy();
    expect(screen.getByText('Rent')).toBeTruthy();
    expect(screen.getAllByText('3,300.00').length).toBeGreaterThan(0);
    expect(screen.queryByText('Same dates last year', { selector: 'th' })).toBeNull();
  });

  it('adds the comparison column when a comparison is returned', async () => {
    apiGet.mockResolvedValue(pl(true));
    renderPage(<ProfitLossPage />);
    expect(await screen.findByText('2,500.00')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').length).toBe(3);
  });

  it('shows the balance sheet and its check', async () => {
    apiGet.mockResolvedValue({
      scope, asOf: '2026-12-15', balanced: true,
      assets: [{ accountId: 'a1', code: '1000', name: 'Cash', amount: '4000.00' }],
      liabilities: [],
      equity: [{ accountId: null, code: null, name: 'Current-period earnings', amount: '4000.00' }],
      totals: { assets: '4000.00', liabilities: '0.00', equity: '4000.00', liabilitiesAndEquity: '4000.00' },
    });
    renderPage(<BalanceSheetPage />);
    expect(await screen.findByText('Current-period earnings')).toBeTruthy();
    expect(screen.getByText('Assets equal liabilities plus equity.')).toBeTruthy();
  });

  it('closes a finished month only after a confirmation, and leaves the current month alone', async () => {
    apiGet.mockResolvedValue([
      { period: '2026-12', year: 2026, month: 12, status: 'OPEN', closedAt: null, closedBy: null, entryCount: 9, closable: false },
      { period: '2026-11', year: 2026, month: 11, status: 'OPEN', closedAt: null, closedBy: null, entryCount: 40, closable: true },
      { period: '2026-10', year: 2026, month: 10, status: 'CLOSED', closedAt: '2026-11-03T08:00:00.000Z', closedBy: 'Aline Admin', entryCount: 33, closable: false },
    ]);
    apiPost.mockResolvedValue({});
    renderPage(<PeriodsPage />);
    expect(await screen.findByText('2026-11')).toBeTruthy();
    const buttons = screen.getAllByRole('button', { name: 'Actions' });
    expect(buttons).toHaveLength(2); // the current month is listed but cannot be closed yet
    fireEvent.click(buttons[0]!);
    expect((screen.getByRole('menuitem', { name: 'Close month' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(buttons[1]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close month' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/cannot be reopened/)).toBeTruthy();
    expect(apiPost).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close month' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/accounting/periods/2026-11/close', {}));
  });
});
