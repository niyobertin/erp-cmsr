// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

import { choose } from '../../test/choose.js';
const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPut = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, put: apiPut, postWithHeaders: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ activeBranchId: 'branch-1' }) }));

const { StockCountsPage } = await import('./StockCountsPage.js');
const { ExpiryPage, ClosingStockPage, LowStockPage } = await import('./StockReportsPages.js');

const RICE = '00000000-0000-4000-8000-0000000000a1';
const BEANS = '00000000-0000-4000-8000-0000000000a2';
const summary = (overrides: Record<string, unknown> = {}) => ({
  id: 'c-1', countNo: 3, status: 'OPEN', warehouseId: 'w1', warehouseName: 'Main warehouse', note: 'Year end', snapshotAt: '2026-12-14T08:00:00.000Z', createdBy: 'Aline',
  createdAt: '2026-12-14T08:00:00.000Z', postedBy: null, postedAt: null, lineCount: 2, countedCount: 0, varianceValue: '0.00', sarNos: [], ...overrides,
});
const line = (itemId: string, name: string, overrides: Record<string, unknown> = {}) => ({
  itemId, itemCd: `CD-${name}`, itemName: name, barcode: name === 'Rice 25kg' ? '6001' : '6002', systemQty: '50.000', countedQty: null, expectedQty: '50.000', difference: null, unitCost: '500.00', varianceValue: null, ...overrides,
});
const detail = (overrides: Record<string, unknown> = {}) => ({ ...summary(), lines: [line(RICE, 'Rice 25kg'), line(BEANS, 'Beans 10kg')], ...overrides });

function renderPage(page: JSX.Element, permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <ConfirmProvider>{page}</ConfirmProvider>
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPut.mockReset();
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/stock/counts?')) return { data: [summary()], page: 1, pageSize: 25, total: 1 };
    if (path.startsWith('/api/v1/stock/counts/c-1')) return detail();
    if (path === '/api/v1/stock/warehouses') return [{ id: 'w1', name: 'Main warehouse', active: true }];
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Inventory > Stock counts (CMSR-47)', () => {
  it('lists counts and opens the counting screen with the live expected quantity', async () => {
    renderPage(<StockCountsPage />, ['stock.adjust']);
    expect(await screen.findByText('#3')).toBeTruthy();
    expect(screen.getByText('0 of 2')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open' }));
    expect(await screen.findByLabelText('Counted Rice 25kg')).toBeTruthy();
    expect(screen.getAllByText('Not counted')).toHaveLength(2);
  });

  it('shows the difference and variance value as you type, and a scan adds 1', async () => {
    renderPage(<StockCountsPage />, ['stock.adjust']);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open' }));
    const rice = (await screen.findByLabelText('Counted Rice 25kg')) as HTMLInputElement;
    fireEvent.change(rice, { target: { value: '47' } });
    const row = rice.closest('tr')!;
    expect(within(row).getByText('-3')).toBeTruthy();
    expect(row.textContent).toContain('-1,500'); // -3 × 500
    const scan = screen.getByLabelText(/Scan or type a code/);
    fireEvent.change(scan, { target: { value: '6002' } });
    fireEvent.submit(scan.closest('form')!);
    expect((screen.getByLabelText('Counted Beans 10kg') as HTMLInputElement).value).toBe('1');
    fireEvent.change(scan, { target: { value: '9999' } });
    fireEvent.submit(scan.closest('form')!);
    expect(await screen.findByText(/"9999" is not on this count/)).toBeTruthy();
  });

  it('saves the typed quantities, then posts after confirmation', async () => {
    apiPut.mockResolvedValue(detail({ countedCount: 1, lines: [line(RICE, 'Rice 25kg', { countedQty: '47.000', difference: '-3.000', varianceValue: '-1500.00' }), line(BEANS, 'Beans 10kg')] }));
    apiPost.mockResolvedValue(detail({ status: 'POSTED', sarNos: [12] }));
    renderPage(<StockCountsPage />, ['stock.adjust']);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open' }));
    fireEvent.change(await screen.findByLabelText('Counted Rice 25kg'), { target: { value: '47' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post count' }));
    await waitFor(() => expect(apiPut).toHaveBeenCalledWith('/api/v1/stock/counts/c-1/lines', { lines: [{ itemId: RICE, countedQty: '47' }] }));
    await screen.findByText('Post this count?');
    fireEvent.click(screen.getAllByRole('button', { name: 'Post count' }).at(-1)!);
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/stock/counts/c-1/post', {}));
  });

  it('is read only without stock.adjust', async () => {
    apiGet.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/v1/stock/counts?')) return { data: [summary()], page: 1, pageSize: 25, total: 1 };
      return detail();
    });
    renderPage(<StockCountsPage />, ['stock.transfer']);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    expect(await screen.findByRole('menuitem', { name: 'View' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New count' })).toBeNull();
  });
});

describe('Inventory > Expiry, closing stock and low stock (CMSR-47)', () => {
  it('colour-codes the days left of each batch', async () => {
    apiGet.mockImplementation(async () => ({
      data: [
        { itemId: RICE, itemCd: 'R1', itemName: 'Milk 1L', warehouseId: 'w1', warehouseName: 'Main', batchNo: 'OLD', expiryDate: '2026-12-10', qty: '5.000', daysLeft: -4 },
        { itemId: RICE, itemCd: 'R1', itemName: 'Milk 1L', warehouseId: 'w1', warehouseName: 'Main', batchNo: 'SOON', expiryDate: '2026-12-20', qty: '8.000', daysLeft: 6 },
        { itemId: RICE, itemCd: 'R1', itemName: 'Milk 1L', warehouseId: 'w1', warehouseName: 'Main', batchNo: 'FAR', expiryDate: '2027-06-01', qty: '9.000', daysLeft: 169 },
      ],
    }));
    renderPage(<ExpiryPage />, ['stock.adjust']);
    expect(await screen.findByText('Expired · 4 days ago')).toBeTruthy();
    expect(screen.getByText('6 days')).toBeTruthy();
    expect(screen.getByText('169 days')).toBeTruthy();
    choose(screen.getByLabelText('Expiring within'), '30');
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('expiringWithinDays=30'))).toBe(true));
  });

  it('asks for the chosen closing date and totals the value', async () => {
    apiGet.mockImplementation(async (path: string) =>
      path.startsWith('/api/v1/stock/closing') ? { date: '2026-12-01', totalValue: '38500.00', rows: [{ itemId: RICE, itemCd: 'R1', itemName: 'Rice 25kg', warehouseId: 'w1', warehouseName: 'Main', qty: '77.000', avgCost: '500.00', value: '38500.00' }] } : [],
    );
    renderPage(<ClosingStockPage />, ['stock.adjust']);
    const date = await screen.findByLabelText('Date');
    fireEvent.change(date, { target: { value: '2026-12-01' } });
    expect(await screen.findAllByText('38,500.00')).not.toHaveLength(0);
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('date=2026-12-01'))).toBe(true));
  });

  it('lists the items below safety quantity', async () => {
    apiGet.mockImplementation(async () => ({ data: [{ itemId: RICE, itemCd: 'R1', itemName: 'Rice 25kg', warehouseId: 'w1', warehouseName: 'Main', qty: '4.000', safetyQty: '10.000', shortBy: '6.000' }] }));
    renderPage(<LowStockPage />, ['stock.adjust']);
    expect(await screen.findByText('Rice 25kg')).toBeTruthy();
    expect(screen.getByText('6')).toBeTruthy();
  });
});
