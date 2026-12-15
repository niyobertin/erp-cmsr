// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, put: vi.fn(), delete: vi.fn(), patch: vi.fn(), postWithHeaders: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'b1' },
  refreshAccessToken: vi.fn(),
}));
vi.mock('../../lib/download.js', () => ({ downloadFile: vi.fn(), downloadInvoicePdf: vi.fn() }));

const { RunsPage } = await import('./RunsPage.js');
const { RunDetailPage } = await import('./RunDetailPage.js');

const totals = { gross: '420000.00', deductions: { PAYE: '60000.00' }, totalDeductions: '90000.00', employer: { RSSB_PENSION_ER: '25200.00' }, totalEmployer: '26460.00', net: '330000.00' };
const slip = { id: 's1', runId: 'r1', period: '2026-11', employeeId: 'e1', employeeName: 'Alice Uwase', position: 'Staff', baseSalary: '300000.00', workingDays: 21, unpaidDays: '0.0', allowances: '0.00', overtime: '0.00', otherDeduction: '0.00', gross: '300000.00', deductions: [{ code: 'PAYE', label: 'PAYE', amount: '48330.00', base: '281100.00', rate: null }], employerContributions: [], totalDeductions: '68393.85', netPay: '231606.15' };
const run = (status: string) => ({ id: 'r1', period: '2026-11', status, employees: 1, totals, createdAt: '2026-12-01T00:00:00Z', approvedAt: null, paidAt: null, payslips: [slip], ratesVerified: false });

const renderAt = (path: string, permissions: string[]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PermissionProvider permissions={permissions as never}>
        <ToastProvider><ConfirmProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes><Route path="/payroll/runs" element={<RunsPage />} /><Route path="/payroll/runs/:id" element={<RunDetailPage />} /></Routes>
          </MemoryRouter>
        </ConfirmProvider></ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  apiGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/payroll/runs') return { data: [run('DRAFT')] };
    if (path === '/api/v1/payroll/runs/r1') return run('DRAFT');
    if (path.startsWith('/api/v1/bank-accounts')) return { data: [] };
    throw new Error(`unexpected ${path}`);
  });
  apiPost.mockResolvedValue(run('APPROVED'));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Payroll screens (CMSR-75)', () => {
  it('lists runs and offers New run only to payroll.manage', async () => {
    renderAt('/payroll/runs', ['payroll.approve']);
    expect(await screen.findByText('2026-11')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New run' })).toBeNull();
    cleanup();
    renderAt('/payroll/runs', ['payroll.manage']);
    expect(await screen.findByRole('button', { name: 'New run' })).toBeTruthy();
  });

  it('shows the placeholder-rates warning, and approving needs a confirmation', async () => {
    renderAt('/payroll/runs/r1', ['payroll.manage', 'payroll.approve']);
    expect(await screen.findByText('Alice Uwase')).toBeTruthy();
    expect(screen.getByText(/placeholders/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve run' }));
    expect(await screen.findByText('Approve this payroll run?')).toBeTruthy();
    expect(apiPost).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve run' }).at(-1)!);
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/payroll/runs/r1/approve', {}));
  });
});
