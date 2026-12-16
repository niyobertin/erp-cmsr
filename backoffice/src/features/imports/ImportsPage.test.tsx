// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@cmsr/shared';
import { en } from '../../i18n/en.js';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter } from 'react-router-dom';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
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
      <MemoryRouter>
        <PermissionProvider permissions={permissions}>
          <ToastProvider>
            <ConfirmProvider>
              <ImportsPage />
            </ConfirmProvider>
          </ToastProvider>
        </PermissionProvider>
      </MemoryRouter>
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
    Element.prototype.scrollIntoView = vi.fn();
    fireEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    fireEvent.click(await screen.findByText(en.imports.statuses['3']));
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('status=3'))).toBe(true));
  });

  it('syncs from the last request when the date is left empty, and shows what came in', async () => {
    apiPost.mockResolvedValue({ resultCd: '000', message: 'ok', received: 2, updated: 1, lastReqDt: '20261214120000' });
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/rra/sync/imports', {}));
    expect(await screen.findByText('2 new, 1 updated.')).toBeTruthy();
  });

  it('asks RRA from a typed request date (RRA #67)', async () => {
    apiPost.mockResolvedValue({ resultCd: '000', message: 'ok', received: 0, updated: 0, lastReqDt: '20261214120000' });
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.change(screen.getByLabelText('Request date (optional)'), { target: { value: '2026-12-15T18:30:05' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/rra/sync/imports', { lastReqDt: '20261215183005' }));
  });

  it('shows the message when the request date is older than the last successful one', async () => {
    apiPost.mockRejectedValue(new ApiClientError(422, { code: 'REQUEST_DATE_TOO_OLD', message: 'Request date must be later than 20261214120000' }));
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(await screen.findByText('Request date must be later than 20261214120000')).toBeTruthy();
  });

  it('offers Map, Approve and Cancel on an open declaration; Approve needs a mapping first', async () => {
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    expect(screen.getByRole('menuitem', { name: 'Map' })).toBeTruthy();
    expect((screen.getByRole('menuitem', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('menuitem', { name: 'Cancel' })).toBeTruthy();
  });

  it('approves a mapped declaration after a confirmation that names the stock and the cost', async () => {
    apiGet.mockResolvedValue({ data: [{ ...row, mappedItemId: 'item-1', landedCost: '3250000.00' }], page: 1, pageSize: 25, total: 1 });
    apiPost.mockResolvedValue({ ...row, statusCd: '3', statusLabel: 'Approved' });
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    expect(screen.getByText('Mapped · Landed 3,250,000.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Approve' }));
    expect(await screen.findByText(/go into stock at a landed cost of 3,250,000.00 RWF/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve and receive' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/imports/i1/approve', {}));
  });

  it('cancels with a reason, and refuses an empty one', async () => {
    apiPost.mockResolvedValue({ ...row, statusCd: '4', statusLabel: 'Cancelled' });
    renderPage(['imports.manage']);
    await screen.findByText('C3460-2019-TZDL');
    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel declaration' }));
    expect(apiPost).not.toHaveBeenCalled();
    expect(await screen.findByText('Enter the reason (at least 3 characters)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'Wrong consignment' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel declaration' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/imports/i1/cancel', { remark: 'Wrong consignment' }));
  });

  it('shows the pending / failed report to RRA on a decided declaration', async () => {
    apiGet.mockResolvedValue({
      data: [{ ...row, statusCd: '3', statusLabel: 'Approved', mappedItemId: 'item-1', landedCost: '1.00', syncStatus: 'FAILED', syncError: '[994] duplicate' }],
      page: 1, pageSize: 25, total: 1,
    });
    renderPage(['imports.manage']);
    expect(await screen.findByText('RRA did not accept the decision: [994] duplicate')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('is read-only for a user who may not sync', async () => {
    renderPage(['audit.view']);
    expect(await screen.findByText('C3460-2019-TZDL')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
  });
});
