// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import { fireEvent, screen, waitFor, within } from '@testing-library/dom';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS, type PermissionCode, type PosBootstrapDto, type PosItemDto, type VsdcHealthDto } from '@cmsr/shared';
import { AuthContext, type AuthState } from '../auth/useAuth.js';
import { useCart, useProformaCart, useTrainingCart } from './cart.js';

import { choose } from '../../test/choose.js';
const vsdc = vi.hoisted(() => ({ value: { health: null as VsdcHealthDto | null, noDevice: false } }));
const apiGet = vi.hoisted(() => vi.fn());
const apiPostH = vi.hoisted(() => vi.fn());

vi.mock('@cmsr/shared/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cmsr/shared/react')>()),
  useVsdcStatus: () => vsdc.value,
}));
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn(), postWithHeaders: apiPostH },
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
  settings: { receiptWidth: 80, maxLineDiscountPct: 0, requireClientMobile: false },
  canOverridePrice: false,
};

const health = (status: VsdcHealthDto['status']): VsdcHealthDto => ({ deviceId: 'd1', branchId: 'b1', status, lastOkAt: null, failures: 0, since: null, checkedAt: null });

function renderPos(trainingMode = false, proformaMode = false) {
  const permissions = trainingMode && !proformaMode ? [PERMISSIONS.SALES_TRAINING] : [PERMISSIONS.SALES_CREATE];
  const auth = {
    status: 'authenticated',
    user: { id: 'u1', username: 'aline', fullName: 'Aline', roleId: 'r', roleName: 'Cashier', permissions, branchIds: ['b1'], branches: [{ id: 'b1', name: 'Head office', bhfId: '00' }], activeBranchId: 'b1', mustChangePassword: false },
    activeBranchId: 'b1',
    setActiveBranchId: vi.fn(),
  } as unknown as AuthState;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={auth}>
          <PermissionsWrapper permissions={permissions}>
            <PosPage trainingMode={trainingMode} proformaMode={proformaMode} />
          </PermissionsWrapper>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const { PermissionProvider } = await import('@cmsr/shared/react');
function PermissionsWrapper({ children, permissions }: { children: ReactNode; permissions: PermissionCode[] }) {
  return <PermissionProvider permissions={permissions}>{children}</PermissionProvider>;
}

beforeEach(() => {
  useCart.getState().clear();
  useTrainingCart.getState().clear();
  useProformaCart.getState().clear();
  apiPostH.mockReset();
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

  it('keeps training in its own permission-gated till and ignores stock levels', async () => {
    useCart.getState().add(item({ id: 'normal-cart-item' }));
    renderPos(true);
    expect((await screen.findByTestId('training-mode-banner')).textContent).toContain('TRAINING MODE');
    const oil = await screen.findByRole('button', { name: 'Cooking oil (1 L)' });
    expect(oil).toHaveProperty('disabled', false);
    fireEvent.click(oil);
    expect(screen.getByLabelText('Quantity of Cooking oil (1 L)')).toHaveProperty('value', '1');
    expect(useTrainingCart.getState().lines).toHaveLength(1);
    expect(useCart.getState().lines).toHaveLength(1);
    expect(apiGet.mock.calls.some(([path]) => String(path).startsWith('/api/v1/sales/stock-check'))).toBe(false);
  });

  it('proforma mode: no stock limit, no payment, issues a proforma with a valid-until date', async () => {
    apiPostH.mockResolvedValue({
      invoice: { id: 'p1', invcNo: 7, label: 'PS', validUntil: '2027-01-15', totals: { totAmt: '4500.00' } },
      receiptText: 'PROFORMA\nline',
      receiptHtml: '',
      change: '0.00',
    });
    renderPos(false, true);
    expect((await screen.findByTestId('proforma-mode-banner')).textContent).toContain('PROFORMA MODE');
    // Out of stock goods can be quoted; nothing is checked against stock.
    fireEvent.click(await screen.findByRole('button', { name: 'Cooking oil (1 L)' }));
    expect(useProformaCart.getState().lines).toHaveLength(1);
    expect(useCart.getState().lines).toHaveLength(0);
    expect(apiGet.mock.calls.some(([path]) => String(path).startsWith('/api/v1/sales/stock-check'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Issue proforma · F8/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Issue proforma' });
    fireEvent.change(within(dialog).getByLabelText(/Valid until/), { target: { value: '2027-01-15' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue proforma' }));
    await waitFor(() => expect(apiPostH).toHaveBeenCalledTimes(1));
    const [path, body] = apiPostH.mock.calls[0]!;
    expect(path).toBe('/api/v1/proformas');
    expect(body).toMatchObject({ validUntil: '2027-01-15', lines: [{ itemId: 'i2', qty: '1' }] });
    expect(body).not.toHaveProperty('payments');
    expect((await screen.findByTestId('proforma-number')).textContent).toBe('#7 (PS)');
    expect(screen.getByTestId('proforma-valid').textContent).toBe('2027-01-15');
    fireEvent.click(screen.getByRole('button', { name: 'New proforma' }));
    await waitFor(() => expect(useProformaCart.getState().lines).toHaveLength(0));
  });

  it('proforma mode shows the VSDC refusal and keeps the cart', async () => {
    apiPostH.mockRejectedValue(new Error('The VSDC is not answering'));
    renderPos(false, true);
    fireEvent.click(await screen.findByRole('button', { name: 'Rice (5 kg)' }));
    fireEvent.click(screen.getByRole('button', { name: /Issue proforma · F8/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Issue proforma' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Issue proforma' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('not answering');
    expect(useProformaCart.getState().lines).toHaveLength(1);
  });

  it('re-prices the cart when the price group changes', async () => {
    renderPos();
    fireEvent.click(await screen.findByRole('button', { name: 'Rice (5 kg)' }));
    expect(screen.getByTestId('line-total').textContent).toBe('2,400.00');
    choose(screen.getByLabelText('Price group'), '2');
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
