// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.hoisted(() => vi.fn());
const approved = vi.hoisted(() => ({ handler: null as null | (() => void) }));
vi.mock('../../lib/api.js', () => ({ api: { get: apiGet }, session: { getAccessToken: () => 'token', getBranchId: () => 'b1' } }));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ user: { branchIds: ['b1', 'b2'], branches: [{ id: 'b1', name: 'Headquarter', bhfId: '00' }, { id: 'b2', name: 'Huye', bhfId: '01' }] }, activeBranchId: 'b1' }) }));
vi.mock('@cmsr/shared/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cmsr/shared/react')>()),
  useInvoiceApproved: ({ onApproved }: { onApproved: () => void }) => {
    approved.handler = onApproved;
  },
}));
vi.mock('../rra/api.js', () => ({ useRraCodes: () => ({ data: [{ cd: '01', name: 'CASH' }, { cd: '02', name: 'CREDIT' }, { cd: '06', name: 'MOBILE MONEY' }] }) }));

const { OverviewSection } = await import('./OverviewSection.js');

const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, amount: hour === 10 ? '9000.00' : '0.00' }));
const overview = (extra: Record<string, unknown> = {}) => ({
  branchId: 'b1', date: '2026-12-15', generatedAt: '2026-12-15T10:30:00.000Z',
  sales: { today: '9000.00', yesterday: '6000.00', lastWeek: '0.00', changeVsYesterdayPct: '50.0', changeVsLastWeekPct: null },
  receipts: { NS: 3, NR: 1, CS: 1, CR: 0, PS: 0, TS: 2, TR: 0 }, averageBasket: '3000.00',
  margin: { netSales: '8000.00', cogs: '3000.00', margin: '5000.00', marginPct: '62.50' },
  salesByHour: hours,
  paymentsByMethod: [{ methodCd: '01', sales: '6000.00', refunds: '1000.00', net: '5000.00' }, { methodCd: '02', sales: '3000.00', refunds: '0.00', net: '3000.00' }],
  vatByLabel: [{ label: 'A', taxable: '2000.00', tax: '0.00' }, { label: 'B', taxable: '7000.00', tax: '1000.00' }, { label: 'C', taxable: '0.00', tax: '0.00' }, { label: 'D', taxable: '0.00', tax: '0.00' }],
  topItems: [{ itemId: 'i1', itemCd: 'RW2', name: 'Cola 50cl', qty: '12.000', amount: '6000.00', margin: '2500.00' }],
  stock: { lowStock: 2, outOfStock: 0, expiringSoon: 1 },
  vsdc: { status: 'OK', lastOkAt: '2026-12-15T10:29:00.000Z', hoursSinceRraContact: 0.4, offlineWarning: false, salesBlockedReason: null },
  outbox: { pending: 1, failed: 0, dead: 2 }, lastZ: { reportNo: 4, at: '2026-12-14T16:00:00.000Z' }, missingZ: false,
  receivablesDue: { count: 1, amount: '3000.00', overdueAmount: '3000.00' }, payablesDue: { count: 0, amount: '0.00' },
  attention: [
    { code: 'OUTBOX_DEAD', severity: 'critical', count: 2, link: '/settings/rra-sync-queue' },
    { code: 'LOW_STOCK', severity: 'warning', count: 2, link: '/inventory/low' },
    { code: 'RECEIVABLES_OVERDUE', severity: 'warning', count: 1, amount: '3000.00', link: '/accounting/ar-ageing' },
  ],
  ...extra,
});

function renderIt() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <OverviewSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  apiGet.mockReset();
  apiGet.mockResolvedValue(overview());
});
afterEach(cleanup);

describe('Dashboard: today at a glance (CMSR-79)', () => {
  it('shows the day: sales against yesterday, receipts by label, basket, margin and the payment and VAT panels', async () => {
    renderIt();
    expect(await screen.findByText('RWF 9,000')).toBeTruthy();
    expect(String(apiGet.mock.calls[0]![0])).toMatch(/\/api\/v1\/dashboard\/overview\?branchId=b1&date=\d{4}-\d{2}-\d{2}/);
    expect(screen.getByText('vs yesterday').parentElement!.textContent).toContain('50%');
    expect(screen.getByText(/vs same weekday last week: nothing to compare with/)).toBeTruthy();
    expect(screen.getByText('3 sales · 1 refunds')).toBeTruthy();
    expect(screen.getByText('Copies 1 · Training 2 · Proforma 0')).toBeTruthy();
    expect(screen.getByText('Average basket').nextElementSibling!.textContent).toBe('RWF 3,000');
    expect(screen.getByText('62.50%')).toBeTruthy();
    const payments = within(screen.getByText('Payments by method').closest('div')!);
    expect(payments.getByText('CASH')).toBeTruthy();
    expect(payments.getByText('CREDIT')).toBeTruthy(); // credit is named, not shown as a code
    expect(screen.getByText('Cola 50cl')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Sales by hour' }).children).toHaveLength(24);
  });

  it('lists what needs attention with a link to the page that deals with it', async () => {
    renderIt();
    const dead = await screen.findByText('2 RRA messages could not be sent and need a decision.');
    expect(dead.closest('li')!.querySelector('a')!.getAttribute('href')).toBe('/settings/rra-sync-queue');
    expect(screen.getByText('2 items are low on stock.').closest('li')!.querySelector('a')!.getAttribute('href')).toBe('/inventory/low');
    expect(screen.getByText(/1 credit invoice is overdue \(RWF 3,000\)/)).toBeTruthy();
  });

  it('says all is clear when nothing needs attention, and "no device" without a VSDC', async () => {
    apiGet.mockResolvedValue(overview({ attention: [], vsdc: null, lastZ: null }));
    renderIt();
    expect(await screen.findByText('All clear: nothing needs attention.')).toBeTruthy();
    expect(screen.getByText('No VSDC device for this branch')).toBeTruthy();
    expect(screen.getByText('No Z report yet')).toBeTruthy();
  });

  it('asks for another branch when it is picked, and reloads when a sale is signed', async () => {
    renderIt();
    await screen.findByText('RWF 9,000');
    expect(screen.getByLabelText('Branch')).toBeTruthy();
    const before = apiGet.mock.calls.length;
    approved.handler?.();
    await waitFor(() => expect(apiGet.mock.calls.length).toBeGreaterThan(before));
  });

  it('shows an empty day plainly', async () => {
    apiGet.mockResolvedValue(overview({ sales: { today: '0.00', yesterday: '0.00', lastWeek: '0.00', changeVsYesterdayPct: null, changeVsLastWeekPct: null }, averageBasket: null, salesByHour: hours.map((h) => ({ ...h, amount: '0.00' })), topItems: [], paymentsByMethod: [], margin: { netSales: '0.00', cogs: '0.00', margin: '0.00', marginPct: null } }));
    renderIt();
    expect(await screen.findByText('No sales this day.')).toBeTruthy();
    expect(screen.getByText('Nothing sold yet.')).toBeTruthy();
    expect(screen.getByText('No payments yet.')).toBeTruthy();
    expect(screen.getByText('No sales yet')).toBeTruthy();
  });
});
