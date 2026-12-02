// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import { fireEvent, screen, waitFor, within } from '@testing-library/dom';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PosBootstrapDto, PosItemDto, VsdcHealthDto } from '@cmsr/shared';
import { AuthContext, type AuthState } from '../auth/useAuth.js';
import { useCart } from './cart.js';

const vsdc = vi.hoisted(() => ({ value: { health: null as VsdcHealthDto | null, noDevice: false } }));
const apiGet = vi.hoisted(() => vi.fn());

vi.mock('@cmsr/shared/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cmsr/shared/react')>()),
  useVsdcStatus: () => vsdc.value,
}));
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn(), postWithHeaders: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'b1' },
}));

const { PosPage } = await import('./PosPage.js');

const item = (overrides: Partial<PosItemDto>): PosItemDto => ({
  id: 'i1',
  itemCd: 'RW2NTU0000001',
  name: 'Rice (5 kg)',
  barcode: '600100',
  categoryId: null,
  itemTyCd: 'FINISHED_PRODUCT',
  taxTyCd: 'B',
  defaultPrice: '2400.00',
  priceL1: null,
  priceL2: '2200.00',
  priceL3: null,
  priceL4: null,
  priceL5: null,
  availableQty: '5.000',
  ...overrides,
});

const BOOTSTRAP: PosBootstrapDto = {
  generatedAt: '2026-12-01T10:00:00Z',
  company: { tradeName: 'Kigali Mart', tin: '999991130' },
  branch: { id: 'b1', name: 'Head office', bhfId: '00', topMessage: null, bottomMessage: null },
  cashier: { id: 'u1', username: 'aline', fullName: 'Aline' },
  items: [
    item({}),
    item({ id: 'i2', name: 'Cooking oil (1 L)', barcode: '600200', defaultPrice: '4500.00', priceL2: null, availableQty: '0.000' }),
    item({ id: 'i3', name: 'Delivery', barcode: null, itemTyCd: 'SERVICE', defaultPrice: '99999999999.99', priceL2: null, availableQty: null }),
  ],
  categories: [],
  paymentMethods: [{ cd: '01', name: 'CASH' }],
  taxRates: [
    { code: 'A', rate: '0.00' },
    { code: 'B', rate: '18.00' },
  ],
  settings: { receiptWidth: 80, maxLineDiscountPct: 0, requireMobileWithoutTin: false },
  canOverridePrice: false,
};

const health = (status: VsdcHealthDto['status']): VsdcHealthDto => ({ deviceId: 'd1', branchId: 'b1', status, lastOkAt: null, failures: 0, since: null, checkedAt: null });

function renderPos() {
  const auth = {
    status: 'authenticated',
    user: { id: 'u1', username: 'aline', fullName: 'Aline', roleId: 'r', roleName: 'Cashier', permissions: ['sales.create'], branchIds: ['b1'], branches: [{ id: 'b1', name: 'Head office', bhfId: '00' }], activeBranchId: 'b1', mustChangePassword: false },
    activeBranchId: 'b1',
    setActiveBranchId: vi.fn(),
  } as unknown as AuthState;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={auth}>
          <PermissionsWrapper>
            <PosPage />
          </PermissionsWrapper>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const { PermissionProvider } = await import('@cmsr/shared/react');
function PermissionsWrapper({ children }: { children: ReactNode }) {
  return <PermissionProvider permissions={['sales.create']}>{children}</PermissionProvider>;
}

beforeEach(() => {
  useCart.getState().clear();
  vsdc.value = { health: health('OK'), noDevice: false };
  apiGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/pos/bootstrap') return BOOTSTRAP;
    if (path.startsWith('/api/v1/sales/stock-check')) return { ok: true, warehouseId: 'w', lines: [] };
    if (path.startsWith('/api/v1/customers')) return { data: [], page: 1, pageSize: 8, total: 0 };
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('POS (CMSR-49)', () => {
  it('adds a product, never above the stock, and disables out-of-stock goods', async () => {
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Rice (5 kg)' }));
    expect(screen.getByLabelText('Quantity of Rice (5 kg)')).toHaveProperty('value', '1');
    for (let i = 0; i < 6; i += 1) fireEvent.click(screen.getByLabelText('One more Rice (5 kg)'));
    expect(screen.getByLabelText('Quantity of Rice (5 kg)')).toHaveProperty('value', '5');
    expect(screen.getAllByRole('status').some((node) => node.textContent?.includes('Only 5 Rice (5 kg) in stock'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Cooking oil (1 L), out of stock' })).toHaveProperty('disabled', true);
  });

  it('re-prices the cart when the price group changes', async () => {
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Rice (5 kg)' }));
    expect(screen.getByTestId('line-total').textContent).toBe('2,400.00');
    fireEvent.change(screen.getByLabelText('Price group'), { target: { value: '2' } });
    expect(screen.getByTestId('line-total').textContent).toBe('2,200.00');
    expect(screen.getByTestId('total-due').textContent).toBe('RWF 2,200.00');
  });

  it('shows a very large total in full (99,999,999,999.99)', async () => {
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Delivery' }));
    expect(screen.getByTestId('total-due').textContent).toBe('RWF 99,999,999,999.99');
    expect(screen.getByTestId('line-total').textContent).toBe('99,999,999,999.99');
  });

  it('disables Pay with the reason while the VSDC is BLOCKED', async () => {
    vsdc.value = { health: health('BLOCKED'), noDevice: false };
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Rice (5 kg)' }));
    expect(screen.getByRole('button', { name: /Pay · F8/ })).toHaveProperty('disabled', true);
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.includes('VSDC is not answering'))).toBe(true);
    fireEvent.keyDown(window, { key: 'F8' });
    expect(screen.queryByRole('dialog', { name: 'Payment' })).toBeNull();
  });

  it('opens the payment screen with F8 and computes the change', async () => {
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Rice (5 kg)' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Pay · F8/ })).toHaveProperty('disabled', false));
    fireEvent.keyDown(window, { key: 'F8' });
    const dialog = screen.getByRole('dialog', { name: 'Payment' });
    fireEvent.change(within(dialog).getByLabelText('Cash tendered'), { target: { value: '5000' } });
    expect(within(dialog).getByTestId('change').textContent).toContain('2,600.00');
  });
});
