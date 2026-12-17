// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ToastProvider } from '../../components/ui/Toast.js';

import { choose } from '../../test/choose.js';
const apiGet = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn(), put: vi.fn(), postWithHeaders: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
const download = vi.hoisted(() => vi.fn());
vi.mock('../../lib/download.js', () => ({ downloadFile: download }));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ activeBranchId: 'branch-1' }) }));

const { PluReportPage } = await import('./PluReportPage.js');

const report = {
  from: '2026-12-08', to: '2026-12-14', groupBy: 'item',
  rows: [{ key: 'i1', itemCd: 'RW2NTU0000001', name: 'Cola', categoryName: 'Drinks', unitPrice: '1180.00', taxTyCd: 'B', taxRate: '18.00', qtySold: '5.000', qtyRefunded: '1.000', netQty: '4.000', amount: '4720.00', remainingStock: '46.000' }],
  totals: { qtySold: '5.000', qtyRefunded: '1.000', netQty: '4.000', amount: '4720.00' },
};

const sheet = (title: string) => ({ title, tradeName: 'Acme', tin: '123456789', dateRange: '2026-12-08 - 2026-12-14', columns: [{ label: 'Item Name', weight: 1 }, { label: 'Amount', weight: 1 }], rows: [['Cola on paper', '4,720.00']], totals: { label: 'Total', labelSpan: 1, cells: ['4,720.00'] }, generatedAt: '2026-12-14T10:00:00.000Z' });

beforeEach(() => {
  apiGet.mockReset();
  download.mockReset();
  apiGet.mockImplementation(async (path: string) => (path.includes('format=sheet') ? sheet('PLU REPORT') : report));
});
afterEach(cleanup);

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PermissionProvider permissions={['reports.xz']}>
        <ToastProvider>
          <PluReportPage />
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

describe('Reports > PLU (CMSR-77)', () => {
  it('lists price, tax, quantities, amount and the stock left', async () => {
    renderPage();
    expect((await screen.findByRole('article', { name: 'PLU REPORT' })).textContent).toContain('Cola on paper');
    fireEvent.click(screen.getByRole('tab', { name: 'Table' }));
    expect(await screen.findByText('Cola')).toBeTruthy();
    const row = screen.getByText('Cola').closest('tr')!;
    expect(row.textContent).toContain('1,180.00');
    expect(row.textContent).toContain('B 18%');
    expect(row.textContent).toContain('4,720.00');
    expect(row.textContent).toContain('46');
  });

  it('downloads the PLU report as PDF on the RRA template', async () => {
    renderPage();
    await screen.findByRole('article', { name: 'PLU REPORT' });
    fireEvent.click(screen.getByRole('button', { name: /Download PDF/ }));
    await waitFor(() => expect(download).toHaveBeenCalledWith(expect.stringMatching(/^\/api\/v1\/reports\/plu\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}&groupBy=item&format=pdf$/), expect.stringMatching(/^PLU_/)));
  });

  it('asks the API for the chosen grouping', async () => {
    renderPage();
    await screen.findByRole('article', { name: 'PLU REPORT' });
    choose(screen.getByLabelText('Group by'), 'category');
    await waitFor(() => expect(apiGet.mock.calls.some(([path]) => String(path).includes('groupBy=category'))).toBe(true));
  });
});
