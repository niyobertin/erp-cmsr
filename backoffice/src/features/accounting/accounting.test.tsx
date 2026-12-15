// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn(), put: vi.fn(), patch: vi.fn(), postWithHeaders: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));

const { ChartOfAccountsPage } = await import('./ChartOfAccountsPage.js');
const { JournalEntriesPage } = await import('./JournalEntriesPage.js');

const accounts = [
  { id: 'a1', code: '1000', name: 'Cash', type: 'ASSET', parentId: null, active: true, isSystem: true, balance: '25000.00' },
  { id: 'a2', code: '4000', name: 'Sales', type: 'INCOME', parentId: null, active: true, isSystem: true, balance: '21186.44' },
  { id: 'a3', code: '6300', name: 'Rent', type: 'EXPENSE', parentId: null, active: true, isSystem: false, balance: '0.00' },
];
const entry = {
  id: 'e1',
  entryNo: 7,
  date: '2026-12-10T10:00:00.000Z',
  sourceType: 'SALE',
  sourceId: 's1',
  memo: 'NS 12',
  reversesId: null,
  reversedById: null,
  postedAt: '2026-12-10T10:00:00.000Z',
  totalDebit: '25000.00',
  lines: [
    { id: 'l1', accountId: 'a1', accountCode: '1000', accountName: 'Cash', debit: '25000.00', credit: '0.00', memo: null },
    { id: 'l2', accountId: 'a2', accountCode: '4000', accountName: 'Sales', debit: '0.00', credit: '21186.44', memo: null },
    { id: 'l3', accountId: 'a4', accountCode: '2100', accountName: 'VAT payable', debit: '0.00', credit: '3813.56', memo: null },
  ],
};

function renderPage(page: 'chart' | 'journal', permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <ConfirmProvider>
            <MemoryRouter>{page === 'chart' ? <ChartOfAccountsPage /> : <JournalEntriesPage />}</MemoryRouter>
          </ConfirmProvider>
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/accounts')) return accounts;
    if (path.startsWith('/api/v1/journal-entries')) return { data: [entry], total: 1, page: 1, pageSize: 20 };
    return [];
  });
});
afterEach(cleanup);

describe('Accounting (CMSR-71)', () => {
  it('shows the chart with balances and lets only accounting.manage add accounts', async () => {
    renderPage('chart', ['audit.view']);
    expect(await screen.findByText('Cash')).toBeTruthy();
    expect(screen.getByText('25,000.00')).toBeTruthy();
    expect(screen.getByText('Income')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add account' })).toBeNull();
    cleanup();
    renderPage('chart', ['accounting.manage']);
    expect(await screen.findByText('Rent')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add account' })).toBeTruthy();
    // Default accounts cannot be switched off from here; a custom one can.
    expect(screen.getAllByRole('button', { name: 'Deactivate' })).toHaveLength(1);
  });

  it('lists entries with debit and credit lines, the source and a reverse button', async () => {
    renderPage('journal', ['accounting.manage']);
    expect(await screen.findByText('Entry 7')).toBeTruthy();
    expect(screen.getByText('Sale')).toBeTruthy();
    expect(screen.getByText('VAT payable')).toBeTruthy();
    expect(screen.getByText('3,813.56')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reverse' })).toBeTruthy();
  });

  it('keeps Post disabled until the new entry balances, and says how far off it is', async () => {
    renderPage('journal', ['accounting.manage']);
    fireEvent.click(await screen.findByRole('button', { name: 'New entry' }));
    const post = await screen.findByRole('button', { name: 'Post entry' });
    expect((post as HTMLButtonElement).disabled).toBe(true);
    const [debit] = screen.getAllByLabelText('Debit');
    fireEvent.change(debit!, { target: { value: '500' } });
    expect(await screen.findByText('Difference 500.00')).toBeTruthy();
    expect((post as HTMLButtonElement).disabled).toBe(true);
    const credits = screen.getAllByLabelText('Credit');
    fireEvent.change(credits[1]!, { target: { value: '500' } });
    expect(await screen.findByText('Balanced')).toBeTruthy();
    expect((post as HTMLButtonElement).disabled).toBe(false);
  });
});
