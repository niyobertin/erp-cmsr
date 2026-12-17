// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn(), put: vi.fn(), postWithHeaders: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../../lib/download.js', () => ({ downloadFile: download }));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ activeBranchId: 'branch-1' }) }));

const { DetailedReportsPage } = await import('./DetailedReportsPage.js');

const table = (kind: string) => ({
  kind, title: `${kind} report`, from: '2026-11-15', to: '2026-12-14', truncated: false,
  columns: [{ key: 'a', label: 'Date', align: 'left' }, { key: 'b', label: 'Total', align: 'right' }],
  rows: [{ a: '2026-12-14', b: '1180.00' }, { a: '2026-12-14', b: '-1180.00' }],
  totals: { a: null, b: '0.00' },
});

const sheet = (title: string) => ({ title, tradeName: 'Acme', tin: '123456789', dateRange: '2026-12-08 - 2026-12-14', columns: [{ label: 'Item Name', weight: 1 }, { label: 'Amount', weight: 1 }], rows: [['Cola on paper', '4,720.00']], totals: { label: 'Total', labelSpan: 1, cells: ['4,720.00'] }, generatedAt: '2026-12-14T10:00:00.000Z' });

beforeEach(() => {
  apiGet.mockReset();
  download.mockReset();
  download.mockResolvedValue(undefined);
  apiGet.mockImplementation(async (path: string) => path.includes('format=sheet') ? sheet('SALES REPORT') : table(path.split('/detailed/')[1]!.split('?')[0]!));
});
afterEach(cleanup);

function renderPage(permissions = ['reports.all']) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <DetailedReportsPage />
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

describe('Reports > Detailed (CMSR-78)', () => {
  it('shows the table with negative refunds and the total, and switches report kind', async () => {
    renderPage();
    expect(await screen.findByRole('article', { name: 'SALES REPORT' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Table' }));
    expect(await screen.findByText('-1180.00')).toBeTruthy();
    expect(screen.getAllByText('Total')).toHaveLength(2); // column header and totals row
    fireEvent.click(screen.getByRole('tab', { name: 'VAT summary' }));
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('/detailed/vat') && String(path).includes('groupBy=month'))).toBe(true));
  });

  it('downloads the same filtered table as Excel', async () => {
    renderPage();
    await screen.findByRole('article', { name: 'SALES REPORT' });
    fireEvent.click(screen.getByRole('button', { name: 'Excel' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(String(download.mock.calls[0]![0])).toContain('/api/v1/reports/detailed/sales?');
    expect(String(download.mock.calls[0]![0])).toContain('format=xls');
  });

  it('is forbidden without reports.all or audit.view', async () => {
    renderPage(['reports.xz']);
    expect(await screen.findByText(/permission|not allowed|forbidden/i)).toBeTruthy();
  });
});
