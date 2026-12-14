// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@cmsr/shared';
import { PermissionProvider } from '@cmsr/shared/react';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, postWithHeaders: vi.fn(), put: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ activeBranchId: 'branch-1' }) }));

const { ImportsPage } = await import('./ImportsPage.js');

const row = {
  id: 'i1', taskCd: '2239078', declarationDate: '2026-01-20', itemSeq: 1, declarationNo: 'C3460-2019-TZDL', hsCode: '20055900000', itemName: 'BAKED BEANS',
  originCountry: 'BR', exportCountry: 'BR', pkg: '2922.00', pkgUnitCd: null, qty: '19946.00', qtyUnitCd: 'KGM', totalWeight: '19945.57', netWeight: '19945.57',
  supplierName: 'ODERICH CONSERVA QUALIDADE BRASIL', agentName: 'BN METRO Ltd', fcurAmount: '296865.60', fcurCode: 'USD', fcurRate: '929.79', rwfValue: '276013849.82',
  statusCd: '2', statusLabel: 'Waiting', mappedItemId: null, landedCost: null,
};

function renderPage(permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <ImportsPage />
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiGet.mockResolvedValue({ data: [row], page: 1, pageSize: 25, total: 1 });
});
afterEach(cleanup);

describe('Purchases > Imports (CMSR-66)', () => {
  it('lists the declarations with status and RWF value', async () => {
    renderPage(['imports.manage']);
    expect(await screen.findByText('C3460-2019-TZDL')).toBeTruthy();
    expect(screen.getByText('BAKED BEANS')).toBeTruthy();
    expect(screen.getByText('20055900000')).toBeTruthy();
    expect(screen.getByText('276,013,849.82')).toBeTruthy(); // fcurAmount × fcurRate
    expect(screen.getByText('296,865.60 USD')).toBeTruthy();
    expect(screen.getByText('ODERICH CONSERVA QUALIDADE BRASIL')).toBeTruthy();
    expect(screen.getByText('Waiting', { selector: 'span' })).toBeTruthy();
  });

  it('filters by status and sends the filters to the API', async () => {
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '3' } });
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('status=3'))).toBe(true));
  });

  it('syncs now, optionally from a request date, and shows what came in', async () => {
    apiPost.mockResolvedValue({ resultCd: '000', message: 'ok', received: 2, updated: 1, lastReqDt: '20261214120000' });
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/rra/sync/imports', {}));
    expect(await screen.findByText('2 new, 1 updated.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Request date (optional)'), { target: { value: '2099-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(apiPost).toHaveBeenLastCalledWith('/api/v1/rra/sync/imports', { lastReqDt: '2099-01-01' }));
  });

  it('shows the message when the request date is older than the last successful one', async () => {
    apiPost.mockRejectedValue(new ApiClientError(422, { code: 'REQUEST_DATE_TOO_OLD', message: 'Request date must be later than 20261214120000' }));
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.change(screen.getByLabelText('Request date (optional)'), { target: { value: '2020-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Request date must be later than 20261214120000')).toBeTruthy();
  });

  it('is read-only for a user who may not sync', async () => {
    renderPage(['audit.view']);
    expect(await screen.findByText('C3460-2019-TZDL')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
  });
});
