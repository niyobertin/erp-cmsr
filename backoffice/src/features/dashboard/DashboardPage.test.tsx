// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardSummaryDto } from '@cmsr/shared';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthContext, type AuthState } from '../auth/useAuth.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'b1' },
}));
// The "today at a glance" section has its own tests (OverviewSection.test.tsx).
vi.mock('./OverviewSection.js', () => ({ OverviewSection: () => null }));
const { DashboardPage } = await import('./DashboardPage.js');

const kpi = { amount: '0.00', changePct: null };
const summary = (from: string, to: string): DashboardSummaryDto => ({
  period: { from, to },
  kpis: { sales: kpi, purchases: kpi, grossProfit: kpi, expenses: kpi },
  performance: [{ date: from, sales: '0.00', purchases: '0.00' }],
  cash: { total: '0.00', cashOnHand: '0.00', bank: '0.00' },
  inventory: { totalItems: 0, lowStock: 0, outOfStock: 0, stockValue: '0.00' },
  recentTransactions: [],
});

function renderPage() {
  const auth = {
    status: 'authenticated',
    user: { id: 'u1', username: 'agnes', fullName: 'Agnes Accountant', branchIds: ['b1'], branches: [{ id: 'b1', name: 'Head office', bhfId: '00' }], permissions: ['reports.all'] },
    activeBranchId: 'b1',
    setActiveBranchId: vi.fn(),
  } as unknown as AuthState;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={['/']}>
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={auth}>
          <ToastProvider>
            <PermissionProvider permissions={['reports.all']}>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/sales/pos" element={<p>POS screen</p>} />
              </Routes>
            </PermissionProvider>
          </ToastProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const lastQuery = () => new URL(`http://x${apiGet.mock.calls.at(-1)![0] as string}`).searchParams;

beforeEach(() => {
  apiGet.mockImplementation(async (path: string) => {
    const params = new URL(`http://x${path}`).searchParams;
    return summary(params.get('from')!, params.get('to')!);
  });
});
afterEach(() => {
  cleanup();
  apiGet.mockReset();
});

describe('Dashboard period filter and quick actions', () => {
  it('starts on this month and refetches for Day, Week and a custom range', async () => {
    renderPage();
    await waitFor(() => expect(apiGet).toHaveBeenCalled());
    const month = lastQuery();
    expect(month.get('from')).toMatch(/^\d{4}-\d{2}-01$/);
    const select = screen.getByRole('combobox', { name: 'Period' }) as HTMLSelectElement;
    expect(select.value).toBe('month');

    fireEvent.change(select, { target: { value: 'day' } });
    await waitFor(() => expect(lastQuery().get('from')).toBe(lastQuery().get('to')));

    fireEvent.change(select, { target: { value: 'week' } });
    await waitFor(() => expect(new Date(`${lastQuery().get('from')}T12:00:00Z`).getUTCDay()).toBe(1));

    fireEvent.change(select, { target: { value: 'custom' } });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('From')));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-30' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect((await screen.findByRole('alert')).textContent).toContain('on or before');

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(apiGet).toHaveBeenLastCalledWith('/api/v1/dashboard/summary?from=2026-11-01&to=2026-11-30'));
  });

  it('opens Quick actions as a keyboard menu next to the greeting and navigates', async () => {
    renderPage();
    const button = screen.getByRole('button', { name: /Quick Actions/ });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    const items = await screen.findAllByRole('menuitem');
    expect(items).toHaveLength(6);
    await waitFor(() => expect(document.activeElement).toBe(items[0]));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'End' });
    expect(document.activeElement).toBe(items[5]);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);
    fireEvent.click(screen.getByRole('menuitem', { name: /Open POS/ }));
    expect(await screen.findByText('POS screen')).toBeTruthy();
  });
});
