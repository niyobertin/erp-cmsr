// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, put: vi.fn(), postWithHeaders: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
const download = vi.hoisted(() => vi.fn());
vi.mock('../../lib/download.js', () => ({ downloadFile: download }));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ activeBranchId: 'branch-1' }) }));

const { DailyReportsPage } = await import('./DailyReportsPage.js');

const data = (overrides: Record<string, unknown> = {}) => ({
  tradeName: 'Acme', tin: '123456789', reportType: 'X', generatedAt: '2026-12-14T10:00:00.000Z', periodFrom: '2026-12-14T06:00:00.000Z', periodTo: '2026-12-14T10:00:00.000Z',
  cisDesignation: 'ERP-CMSR 1.0', mrc: 'WIS01', nsTotal: '3540.00', nsTotalByGroup: { A: '0.00', B: '3540.00', C: '0.00', D: '0.00' }, nsCount: 2, nrTotal: '1180.00', nrCount: 1,
  taxableByRate: [], taxByRate: [], openingDeposit: '0.00', itemsSold: '3', copies: { count: 0, amount: '0.00' }, training: { count: 0, amount: '0.00' }, proforma: { count: 0, amount: '0.00' },
  paymentsByMethod: [], discounts: '0.00', otherReductions: '0.00', incompleteSales: 0, ...overrides,
});
const z = { id: 'z1', reportNo: 4, periodFrom: '2026-12-13T06:00:00.000Z', periodTo: '2026-12-14T06:00:00.000Z', createdAt: '2026-12-14T06:00:00.000Z', createdBy: 'Aline', data: data({ reportType: 'Z', reportNo: 4 }), printedText: 'Z REPORT # 4\nline' };

function renderPage(permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <ConfirmProvider>
            <DailyReportsPage />
          </ConfirmProvider>
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  download.mockReset();
  apiGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/reports/x') return { data: data(), printedText: 'X REPORT\nTotal 3,540.00' };
    if (path.startsWith('/api/v1/reports/z?')) return { data: [z], page: 1, pageSize: 25, total: 1 };
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Reports > X / Z (CMSR-76)', () => {
  it('shows the X report and the Z history', async () => {
    renderPage(['reports.xz']);
    expect(await screen.findByText(/X REPORT/)).toBeTruthy();
    expect(await screen.findByText('#4')).toBeTruthy();
    expect(screen.getAllByText('3,540.00').length).toBeGreaterThan(0);
  });

  it('downloads the X and the Z report as PDF on the RRA template', async () => {
    renderPage(['reports.xz']);
    await screen.findByText('#4');
    fireEvent.click(screen.getAllByRole('button', { name: /^Download PDF$/ })[0]!);
    await waitFor(() => expect(download).toHaveBeenCalledWith('/api/v1/reports/x?format=pdf', 'X_Report.pdf'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Actions' })[0]!);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Download PDF #4' }));
    await waitFor(() => expect(download).toHaveBeenCalledWith('/api/v1/reports/z/4?format=pdf', 'Z_Report_4.pdf'));
  });

  it('closes the day after confirmation and shows the new Z report', async () => {
    apiPost.mockResolvedValue({ ...z, reportNo: 5, id: 'z2', printedText: 'Z REPORT # 5' });
    renderPage(['reports.xz']);
    fireEvent.click(await screen.findByRole('button', { name: 'Close the day (Z report)' }));
    await screen.findByText('Close the day?');
    fireEvent.click(screen.getByRole('button', { name: 'Create Z report' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/reports/z', {}));
    expect(await screen.findByText('Z report #5')).toBeTruthy();
  });

  it('is read only for reports.all: no close or print buttons', async () => {
    renderPage(['reports.all']);
    expect(await screen.findByText(/X REPORT/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close the day (Z report)' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Print X report' })).toBeNull();
  });
});
