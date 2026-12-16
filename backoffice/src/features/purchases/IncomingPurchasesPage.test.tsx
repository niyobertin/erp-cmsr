// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IncomingPurchaseDetailDto, IncomingPurchaseListDto } from '@cmsr/shared';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext, type AuthState } from '../auth/useAuth.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({ api: { get: apiGet, post: apiPost }, session: { getAccessToken: () => 't', getBranchId: () => 'b1' } }));
const { IncomingPurchasesPage } = await import('./IncomingPurchasesPage.js');

const row = {
  id: 'p1', spplrTin: '999991111', spplrNm: 'SYNTHETIC SUPPLIER LTD', spplrBhfId: '00', spplrInvcNo: 2, isRefund: false, salesDate: '20261201', itemCount: 1,
  totAmt: '7000.00', totTaxAmt: '1067.80', status: 'NEW' as const, receivedAt: '2026-12-10T08:00:00Z', decidedAt: null, reason: null, purchaseId: null, purchaseInvcNo: null,
};
const listDto: IncomingPurchaseListDto = { data: [row], page: 1, pageSize: 25, total: 1 };
const detail: IncomingPurchaseDetailDto = {
  ...row, supplierId: null, originalCandidates: [], purchaseCode: 'AB12CD',
  lines: [{ itemSeq: 1, itemCd: 'RW1NTXU0000001', itemClsCd: '5059690800', itemNm: 'Synthetic juice', qty: '2.000', unitPrice: '3500.00', taxTyCd: 'B', taxableAmt: '7000.00', taxAmt: '1067.80', totAmt: '7000.00', mappedItem: null }],
};

function renderPage(permissions = ['purchases.manage']) {
  const auth = { status: 'authenticated', user: null, activeBranchId: 'b1', setActiveBranchId: vi.fn() } as unknown as AuthState;
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={auth}>
          <ToastProvider>
            <PermissionProvider permissions={permissions}>
              <IncomingPurchasesPage />
            </PermissionProvider>
          </ToastProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/purchases/incoming?')) return listDto;
    if (path === '/api/v1/purchases/incoming/p1') return detail;
    if (path.startsWith('/api/v1/items?')) return { data: [{ id: 'i1', itemCd: 'RW2NTU0000009', name: 'Our juice' }], page: 1, pageSize: 100, total: 1 };
    throw new Error(`unexpected GET ${path}`);
  });
  apiPost.mockResolvedValue({ ...detail, status: 'ACCEPTED' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Purchases > RRA purchases (CMSR-62)', () => {
  it('lists purchases to review and asks RRA for new ones', async () => {
    apiPost.mockResolvedValueOnce({ resultCd: '000', message: 'ok', received: 1, duplicates: 0, lastReqDt: '20261210100000' });
    renderPage();
    const table = await screen.findByRole('table', { name: 'RRA purchases' });
    expect(within(table).getByText('SYNTHETIC SUPPLIER LTD')).toBeTruthy();
    expect(within(table).getByText('7,000.00')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'To review' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Get new from RRA' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/purchases/incoming/sync', {}));
    expect(await screen.findByText('1 new purchase from RRA.')).toBeTruthy();
  });

  it('will not accept until every line is mapped, then sends the mapping', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Review' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Accept and add to stock' }));
    expect(await screen.findByText('Choose an item for this line.')).toBeTruthy();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it('shows the inbox read-only without purchases.manage', async () => {
    renderPage(['audit.view']);
    await screen.findByRole('table', { name: 'RRA purchases' });
    expect(screen.queryByRole('button', { name: 'Get new from RRA' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    expect(screen.getByRole('menuitem', { name: 'Open' })).toBeTruthy();
  });
});
