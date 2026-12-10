// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarginReportDto, StockValuationDto } from '@cmsr/shared';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext, type AuthState } from '../auth/useAuth.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'b1' },
}));

const { StockValuationPage } = await import('./StockValuationPage.js');
const { MarginPage } = await import('./MarginPage.js');

const valuation: StockValuationDto = {
  asOf: null,
  rows: [
    { itemId: 'i1', itemCd: 'RW2NTU0000001', name: 'Coffee', categoryId: null, categoryName: 'Drinks', warehouseId: 'w1', warehouseName: 'Main', qty: '23.000', avgCost: '123.57', value: '2842.11' },
  ],
  totalValue: '2842.11',
};
const margin: MarginReportDto = {
  from: '2026-11-11',
  to: '2026-12-10',
  groupBy: 'category',
  rows: [
    { key: 'c1', label: 'Drinks', itemCd: null, qty: '3.000', netSales: '600.00', cogs: '345.00', margin: '255.00', marginPct: '42.50' },
    { key: null, label: 'Uncategorised', itemCd: null, qty: '1.000', netSales: '100.00', cogs: '120.00', margin: '-20.00', marginPct: '-20.00' },
  ],
  totals: { netSales: '700.00', cogs: '465.00', margin: '235.00', marginPct: '33.57' },
};

function renderWith(page: ReactNode, permissions: string[] = ['reports.all']) {
  const auth = { status: 'authenticated', user: null, activeBranchId: 'b1', setActiveBranchId: vi.fn() } as unknown as AuthState;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={auth}>
          <ToastProvider>
            <PermissionProvider permissions={permissions}>{page}</PermissionProvider>
          </ToastProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/reports/stock-valuation')) return valuation;
    if (path.startsWith('/api/v1/reports/margin')) return margin;
    if (path === '/api/v1/stock/warehouses') return [{ id: 'w1', name: 'Main', isDefault: true, active: true }];
    if (path.startsWith('/api/v1/categories')) return { data: [{ id: 'c1', name: 'Drinks', parentId: null, active: true }] };
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(() => {
  cleanup();
  apiGet.mockReset();
});

describe('Reports > Stock valuation (CMSR-48)', () => {
  it('shows each line and the total value, and asks for the value at the end of a past day', async () => {
    renderWith(<StockValuationPage />);
    const table = await screen.findByRole('table', { name: 'Stock valuation' });
    expect(within(table).getByText('Coffee')).toBeTruthy();
    expect(within(table).getByText('123.57')).toBeTruthy();
    expect(within(table).getAllByText('2,842.11')).toHaveLength(2);
    expect(screen.getByText('2,842.11 RWF')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/As of/), { target: { value: '2026-11-30' } });
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith('/api/v1/reports/stock-valuation?asOf=2026-11-30'));
  });

  it('is refused without a report permission', () => {
    renderWith(<StockValuationPage />, ['sales.create']);
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('Reports > Margin (CMSR-48)', () => {
  it('shows totals, a labelled bar per category and a negative margin in red', async () => {
    renderWith(<MarginPage />);
    const table = await screen.findByRole('table', { name: 'Margin' });
    expect(screen.getByText('33.57 %')).toBeTruthy();
    expect(screen.getByText('Margin by category', { exact: false })).toBeTruthy();
    const loss = within(table).getByText('-20.00', { selector: 'td.font-semibold' });
    expect(loss.className).toContain('text-red-700');
    expect(apiGet).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/v1\/reports\/margin\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}&groupBy=category$/));
  });

  it('switches to items and stops querying an inverted date range', async () => {
    renderWith(<MarginPage />);
    await screen.findByRole('table', { name: 'Margin' });
    fireEvent.click(screen.getByLabelText('Item'));
    await waitFor(() => expect(apiGet).toHaveBeenCalledWith(expect.stringContaining('groupBy=item')));
    const calls = apiGet.mock.calls.length;
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-01-01' } });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(apiGet.mock.calls.length).toBe(calls);
  });
});
