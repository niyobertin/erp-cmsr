// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CashMovementListDto, CashShiftDto } from '@cmsr/shared';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext, type AuthState } from '../auth/useAuth.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, postWithHeaders: vi.fn() },
  session: { getAccessToken: () => 't', getBranchId: () => 'b1' },
}));
const { CashPage } = await import('./CashPage.js');

const shift: CashShiftDto = {
  id: 's1',
  companyId: 'c1',
  branchId: 'b1',
  deviceId: 'd1',
  status: 'OPEN',
  openedById: 'u1',
  openedByName: 'Aline',
  closedById: null,
  closedByName: null,
  openedAt: '2026-12-12T06:00:00.000Z',
  closedAt: null,
  closingNote: null,
  totals: {
    openingFloat: '5000.00',
    cashSales: '1500.00',
    cashRefunds: '0.00',
    cashIn: '0.00',
    cashOut: '0.00',
    expectedCash: '6500.00',
    countedCash: null,
    variance: null,
    saleCount: 1,
    refundCount: 0,
    saleTotal: '2000.00',
    refundTotal: '0.00',
    payments: [{ methodCd: '01', methodName: 'CASH', sales: '1500.00', refunds: '0.00', net: '1500.00' }],
  },
};

const movements: CashMovementListDto = {
  data: [{ id: 'm1', shiftId: 's1', type: 'IN', amount: '2000.00', reason: 'Float top-up', reference: null, occurredAt: '2026-12-12T07:00:00.000Z', createdById: 'u1', createdByName: 'Aline' }],
  page: 1,
  pageSize: 50,
  total: 1,
};

const emptyList = { data: [], page: 1, pageSize: 25, total: 0 };

function renderPage() {
  const auth = {
    status: 'authenticated',
    user: null,
    activeBranchId: 'b1',
    setActiveBranchId: vi.fn(),
  } as unknown as AuthState;
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={auth}>
          <ToastProvider>
            <PermissionProvider permissions={['cash.shift', 'cash.movement']}>
              <CashPage />
            </PermissionProvider>
          </ToastProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/cash/shifts/current') return null;
    if (path.startsWith('/api/v1/cash/shifts?')) return emptyList;
    if (path.startsWith('/api/v1/cash/movements')) return { data: [], page: 1, pageSize: 50, total: 0 };
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Sales > Cash desk (CMSR-68, CMSR-69)', () => {
  it('opens a shift from the cash desk with the counted float', async () => {
    apiPost.mockResolvedValue(shift);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open shift' }));
    const dialog = await screen.findByRole('dialog', { name: 'Open the shift' });
    fireEvent.change(within(dialog).getByLabelText(/Opening float/), { target: { value: '5000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open shift' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/cash/shifts', { openingFloat: 5000, note: undefined }));
  });

  it('shows the expected drawer and validates a withdrawal before sending it', async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/v1/cash/shifts/current') return shift;
      if (path.startsWith('/api/v1/cash/shifts?')) return { ...emptyList, data: [shift], total: 1 };
      if (path.startsWith('/api/v1/cash/movements')) return movements;
      throw new Error(`unexpected GET ${path}`);
    });
    apiPost.mockResolvedValue({});
    renderPage();
    expect((await screen.findAllByText('6,500.00')).length).toBeGreaterThan(0);
    expect(screen.getByText('Float top-up')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Cash out/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save movement' }));
    expect(await screen.findByText('Amount must be more than 0')).toBeTruthy();
    expect(screen.getByText('Give a reason (at least 3 characters)')).toBeTruthy();
    expect(apiPost).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Taxi for delivery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save movement' }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith('/api/v1/cash/movements', { type: 'OUT', amount: 500, reason: 'Taxi for delivery', reference: undefined }),
    );
  });

  it('closes the shift with the counted cash, showing the variance live', async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/v1/cash/shifts/current') return shift;
      if (path.startsWith('/api/v1/cash/shifts?')) return { ...emptyList, data: [shift], total: 1 };
      if (path.startsWith('/api/v1/cash/movements')) return { data: [], page: 1, pageSize: 50, total: 0 };
      throw new Error(`unexpected GET ${path}`);
    });
    apiPost.mockResolvedValue({ ...shift, status: 'CLOSED', totals: { ...shift.totals, countedCash: '6400.00', variance: '-100.00' } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Close shift' }));
    const dialog = await screen.findByRole('dialog', { name: 'Close the shift' });
    fireEvent.change(within(dialog).getByLabelText(/Counted cash/), { target: { value: '6400' } });
    expect(within(dialog).getByText('-100.00')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close shift' }));
    await waitFor(() =>
      expect(apiPost).toHaveBeenCalledWith('/api/v1/cash/shifts/s1/close', { countedCash: 6400, note: undefined }),
    );
  });

  it('gives the Auditor a read-only view', async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path === '/api/v1/cash/shifts/current') return shift;
      if (path.startsWith('/api/v1/cash/shifts?')) return { ...emptyList, data: [shift], total: 1 };
      if (path.startsWith('/api/v1/cash/movements')) return { data: [], page: 1, pageSize: 50, total: 0 };
      throw new Error(`unexpected GET ${path}`);
    });
    const auth = { status: 'authenticated', user: null, activeBranchId: 'b1', setActiveBranchId: vi.fn() } as unknown as AuthState;
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <AuthContext.Provider value={auth}>
            <ToastProvider>
              <PermissionProvider permissions={['audit.view', 'cash.shift']}>
                <CashPage />
              </PermissionProvider>
            </ToastProvider>
          </AuthContext.Provider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    const table = await screen.findByRole('table', { name: 'Shift history' });
    expect(within(table).getByText('6,500.00')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cash in' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Cash out/ })).toBeNull();
  });
});
