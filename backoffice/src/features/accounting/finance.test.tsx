// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPut = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, put: apiPut, patch: vi.fn(), postWithHeaders: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
  refreshAccessToken: vi.fn(),
}));
vi.mock('../../lib/download.js', () => ({ downloadFile: download, downloadInvoicePdf: vi.fn() }));

const { AgeingPage } = await import('./AgeingPage.js');
const { ExpensesPage } = await import('./ExpensesPage.js');
const { BankReconciliationPage } = await import('./BankReconciliationPage.js');

const zeroes = { current: '0.00', d0_30: '0.00', d31_60: '0.00', d61_90: '0.00', d90plus: '0.00' };
const ageing = (reconciled: boolean) => ({
  kind: 'AR',
  asOf: '2026-12-15',
  parties: [{ partyId: 'c1', name: 'Slow Payer', buckets: { ...zeroes, d31_60: '40000.00' }, total: '40000.00', credit: '0.00', documents: [{ id: 'i1', reference: 'NS 12', dueDate: '2026-10-20', daysPastDue: 56, bucket: 'd31_60', openBalance: '40000.00' }] }],
  totals: { ...zeroes, d31_60: '40000.00' },
  total: '40000.00',
  credits: '0.00',
  net: '40000.00',
  ledger: { accountCode: '1200', accountName: 'Accounts receivable', balance: reconciled ? '40000.00' : '40777.00' },
  difference: reconciled ? '0.00' : '777.00',
  reconciled,
});
const rec = (difference: string, status = 'OPEN') => ({
  id: 'r1', bankAccountId: 'b1', bankAccountName: 'BK Main', ledgerAccountCode: '1100', statementDate: '2026-12-15', statementBalance: '97200.00', status,
  createdAt: '2026-12-15T10:00:00.000Z', closedAt: null, clearedBalance: '97500.00', difference, lineCount: 2, matchedCount: 1,
  statementLines: [
    { id: 's1', date: '2026-12-09', ref: 'Deposit', amount: '100000.00', journalLineId: 'j1', suggestedJournalLineId: null },
    { id: 's2', date: '2026-12-14', ref: 'SMS banking fee', amount: '-300.00', journalLineId: null, suggestedJournalLineId: 'j2' },
  ],
  ledgerLines: [
    { id: 'j1', date: '2026-12-09', entryNo: 4, memo: 'Capital', amount: '100000.00', matchedStatementLineId: 's1' },
    { id: 'j2', date: '2026-12-14', entryNo: 6, memo: 'SMS banking fee', amount: '-300.00', matchedStatementLineId: null },
  ],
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
  apiPut.mockReset();
  download.mockReset();
});
afterEach(cleanup);

describe('Ageing, expenses and bank reconciliation screens (CMSR-72)', () => {
  it('shows the ageing by bucket, drills into the documents, exports, and says when the ledger agrees', async () => {
    apiGet.mockResolvedValue(ageing(true));
    renderPage(<AgeingPage kind="AR" />);
    expect(await screen.findByText('Slow Payer')).toBeTruthy();
    expect(screen.getAllByText('40,000.00').length).toBeGreaterThan(1);
    expect(screen.getByText('The ageing agrees with the ledger.')).toBeTruthy();
    fireEvent.click(screen.getByText('Slow Payer'));
    expect(await screen.findByText('NS 12')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Excel/ }));
    await waitFor(() => expect(download).toHaveBeenCalledWith(expect.stringContaining('/api/v1/ar/ageing?'), 'ar-ageing.xls'));
    expect(String(download.mock.calls[0]![0])).toContain('format=xls');
  });

  it('warns when the ledger and the open documents differ', async () => {
    apiGet.mockResolvedValue(ageing(false));
    renderPage(<AgeingPage kind="AR" />);
    expect(await screen.findByText(/differs from the open documents by 777\.00/)).toBeTruthy();
  });

  it('lists expenses with the total and a receipt link, and hides Record expense from a reader', async () => {
    apiGet.mockImplementation(async (path: string) =>
      path.startsWith('/api/v1/expenses')
        ? { data: [{ id: 'e1', expenseNo: 'EXP-0001', accountId: 'a1', accountCode: '6300', accountName: 'Rent', amount: '150000.00', methodCd: '01', bankAccountId: null, bankAccountName: null, payee: 'Landlord', description: 'December rent', spentAt: '2026-12-10T10:00:00.000Z', attachment: { name: 'rent.pdf', mime: 'application/pdf', size: 10 }, createdBy: 'Aline' }], total: 1, page: 1, pageSize: 25, sum: '150000.00' }
        : [],
    );
    renderPage(<ExpensesPage />, ['audit.view']);
    expect(await screen.findByText('EXP-0001')).toBeTruthy();
    expect(screen.getByText('6300 Rent')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record expense' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Open/ }));
    await waitFor(() => expect(download).toHaveBeenCalledWith('/api/v1/expenses/e1/attachment', 'rent.pdf'));
  });

  it('shows the difference, keeps Close disabled until it is zero, and matches all suggestions in one call', async () => {
    apiGet.mockImplementation(async (path: string) => (path === '/api/v1/bank/reconciliations' ? [rec('-300.00')] : rec('-300.00')));
    apiPut.mockResolvedValue(rec('0.00'));
    renderPage(<BankReconciliationPage />);
    fireEvent.click(await screen.findByText('BK Main'));
    expect(await screen.findByText('SMS banking fee', { selector: 'li span' })).toBeTruthy();
    expect(screen.getAllByText('-300.00').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: /Close reconciliation/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Match all suggestions \(1\)/ }));
    await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/api/v1/bank/reconciliations/r1/matches', { matches: [{ statementLineId: 's2', journalLineId: 'j2' }] }));
  });

  it('cannot change a closed reconciliation', async () => {
    apiGet.mockImplementation(async (path: string) => (path === '/api/v1/bank/reconciliations' ? [rec('0.00', 'CLOSED')] : rec('0.00', 'CLOSED')));
    renderPage(<BankReconciliationPage />);
    fireEvent.click(await screen.findByText('BK Main'));
    expect(await screen.findByText('This reconciliation is closed and cannot change.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Close reconciliation/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Import statement/ })).toBeNull();
  });
});
