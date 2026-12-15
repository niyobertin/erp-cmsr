// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, postWithHeaders: vi.fn(), put: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-2' },
}));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ activeBranchId: 'branch-2' }) }));

const { TransfersPage } = await import('./TransfersPage.js');

const ITEM = '00000000-0000-4000-8000-0000000000a1';
const transfer = (overrides: Record<string, unknown> = {}) => ({
  id: 'tr-1', status: 'SENT', fromBranchId: 'branch-1', fromBranchName: 'Head office', toBranchId: 'branch-2', toBranchName: 'Second branch', sarNo: 7,
  note: 'Weekly top-up', createdBy: 'Aline', createdAt: '2026-12-14T10:00:00.000Z', receivedBy: null, receivedAt: null, seenOnRraAt: null, hasDiscrepancy: false,
  lines: [{ itemId: ITEM, itemCd: 'RW2NTU0000001', itemName: 'Sugar 50kg', sentQty: '40.000', receivedQty: null, difference: null, unitCost: '800.00' }],
  ...overrides,
});

function renderPage(permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <TransfersPage />
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/stock/transfers/destinations')) return { data: [{ id: 'branch-1', bhfId: '00', name: 'Head office' }] };
    if (path.startsWith('/api/v1/stock/transfers?')) return { data: [transfer()], page: 1, pageSize: 25, total: 1 };
    if (path === '/api/v1/stock/warehouses') return [{ id: 'w1', name: 'Main', active: true }];
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Inventory > Transfers (CMSR-46)', () => {
  it('lists transfers with status and whether RRA lists them, asking for the chosen direction', async () => {
    renderPage(['stock.transfer']);
    expect(await screen.findByText('#7')).toBeTruthy();
    // "On the way" is also an option of the status filter, so look inside the transfer's row.
    expect(screen.getByText('#7').closest('tr')!.textContent).toContain('On the way');
    expect(screen.getByText('Not on RRA yet')).toBeTruthy();
    expect(apiGet.mock.calls.some(([path]) => String(path).includes('direction=out'))).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Received' }));
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('direction=in'))).toBe(true));
  });

  it('shows "Seen on RRA" once the worker has seen the movement', async () => {
    apiGet.mockImplementation(async (path: string) => (path.startsWith('/api/v1/stock/transfers?') ? { data: [transfer({ seenOnRraAt: '2026-12-14T10:20:00.000Z' })], page: 1, pageSize: 25, total: 1 } : []));
    renderPage(['stock.transfer']);
    expect(await screen.findByText('Seen on RRA')).toBeTruthy();
  });

  it('receives what arrived: defaults to everything sent, flags the missing quantity and sends the lines', async () => {
    apiPost.mockResolvedValue(transfer({ status: 'DISCREPANCY', hasDiscrepancy: true }));
    renderPage(['stock.transfer']);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Receive' }));
    const input = (await screen.findByLabelText('Received Sugar 50kg')) as HTMLInputElement;
    expect(input.value).toBe('40.000');
    fireEvent.change(input, { target: { value: '36' } });
    expect(screen.getByText('4')).toBeTruthy(); // missing
    fireEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/stock/transfers/tr-1/receive', { lines: [{ itemId: ITEM, receivedQty: '36' }] }));
  });

  it('does not let more be received than was sent', async () => {
    renderPage(['stock.transfer']);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Receive' }));
    fireEvent.change(await screen.findByLabelText('Received Sugar 50kg'), { target: { value: '41' } });
    expect(screen.getByText('More than was sent.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Confirm receipt' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('highlights a transfer that arrived short, and shows the difference in the details', async () => {
    apiGet.mockImplementation(async (path: string) =>
      path.startsWith('/api/v1/stock/transfers?')
        ? { data: [transfer({ status: 'DISCREPANCY', hasDiscrepancy: true, receivedBy: 'Moses', receivedAt: '2026-12-15T09:00:00.000Z', lines: [{ itemId: ITEM, itemCd: 'x', itemName: 'Sugar 50kg', sentQty: '40.000', receivedQty: '36.000', difference: '4.000', unitCost: '800.00' }] })], page: 1, pageSize: 25, total: 1 }
        : [],
    );
    renderPage(['stock.transfer']);
    expect(await screen.findByText('1 item received short')).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Receive' })).toBeNull(); // already received
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Details' }));
    expect(await screen.findByText('Transfer 7')).toBeTruthy();
    expect(screen.getByText('36')).toBeTruthy();
  });

  it('sends a new transfer only with a destination and an item', async () => {
    apiPost.mockResolvedValue(transfer());
    renderPage(['stock.transfer']);
    fireEvent.click(await screen.findByRole('button', { name: 'New transfer' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send stock' }));
    expect(apiPost).not.toHaveBeenCalled();
    expect(await screen.findByText('Choose the receiving branch.')).toBeTruthy();
  });

  it('is read-only for a user who may not transfer', async () => {
    renderPage(['audit.view']);
    expect(await screen.findByText('#7')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New transfer' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Receive' })).toBeNull();
  });
});
