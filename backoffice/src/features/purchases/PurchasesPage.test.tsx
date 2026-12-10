// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PurchaseDetailDto, PurchaseListDto } from '@cmsr/shared';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext, type AuthState } from '../auth/useAuth.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPostWithHeaders = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({ api: { get: apiGet, post: vi.fn(), postWithHeaders: apiPostWithHeaders }, session: { getAccessToken: () => 't', getBranchId: () => 'b1' } }));
const { PurchasesPage } = await import('./PurchasesPage.js');

const row = {
  id: 'p1', invcNo: 1, receiptTypeCd: 'P' as const, registrationType: 'M' as const, status: 'APPROVED' as const, supplierId: 's1', supplierName: 'Local farm',
  spplrTin: null, spplrInvcNo: 77, purchaseDate: '2026-12-10', totalAmount: '11800.00', totTaxAmt: '1800.00', syncStatus: 'SENT' as const, syncError: null, orgInvcNo: 0, originalPurchaseId: null,
};
const list: PurchaseListDto = { data: [row], page: 1, pageSize: 25, total: 1 };
const detail: PurchaseDetailDto = {
  ...row, paymentTypeCd: '01', purchaseCode: null, remark: null,
  lines: [{ itemSeq: 1, itemId: 'i1', itemCd: 'RW2NTU0000001', itemName: 'Maize flour', qty: '10.000', unitPrice: '1180.00', discountRate: '0.00', taxTyCd: 'B', taxableAmt: '11800.00', taxAmt: '1800.00', totalAmt: '11800.00', returnableQty: '7.000' }],
};

function renderPage() {
  const auth = { status: 'authenticated', user: null, activeBranchId: 'b1', setActiveBranchId: vi.fn() } as unknown as AuthState;
  return render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={auth}>
          <ToastProvider>
            <PermissionProvider permissions={['purchases.manage']}>
              <PurchasesPage />
            </PermissionProvider>
          </ToastProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/purchases?')) return list;
    if (path === '/api/v1/purchases/p1') return detail;
    if (path.startsWith('/api/v1/suppliers')) return { data: [{ id: 's1', name: 'Local farm', tin: null, active: true }], page: 1, pageSize: 100, total: 1 };
    if (path.startsWith('/api/v1/items')) return { data: [{ id: 'i1', itemCd: 'RW2NTU0000001', name: 'Maize flour', taxTyCd: 'B', active: true }], page: 1, pageSize: 100, total: 1 };
    if (path.startsWith('/api/v1/rra/codes')) return { data: [{ cd: '01', name: 'CASH' }] };
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Purchases > Purchases (CMSR-63)', () => {
  it('lists purchases and validates the new purchase form before sending', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Purchases' });
    expect(within(table).getByText('Local farm')).toBeTruthy();
    expect(within(table).getByText('Sent to RRA')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New purchase' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save purchase' }));
    await waitFor(() => expect(screen.getAllByText('Choose the supplier').some((node) => node.tagName === 'P')).toBe(true));
    expect(apiPostWithHeaders).not.toHaveBeenCalled();
  });

  it('refuses to return more than is left on a line, then sends the return with an Idempotency-Key', async () => {
    apiPostWithHeaders.mockResolvedValue({ ...detail, id: 'r1', invcNo: 2, receiptTypeCd: 'R' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Return to supplier' }));
    fireEvent.change(screen.getByLabelText('Return'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Reason for the return'), { target: { value: 'Damaged bags' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save return' }));
    expect((await screen.findByRole('alert')).textContent).toContain('cannot return more');
    fireEvent.change(screen.getByLabelText('Return'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save return' }));
    await waitFor(() =>
      expect(apiPostWithHeaders).toHaveBeenCalledWith('/api/v1/purchases/p1/return', { reason: 'Damaged bags', lines: [{ itemSeq: 1, qty: 3 }] }, { 'Idempotency-Key': expect.any(String) }),
    );
  });
});
