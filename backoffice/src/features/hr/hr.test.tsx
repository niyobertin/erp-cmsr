// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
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

const { EmployeesPage } = await import('./EmployeesPage.js');
const { MyHrPage, LeavePage } = await import('./TimePages.js');

const row = { id: 'e1', fullName: 'Aline Uwase', position: 'Accountant', branchId: 'b1', branchName: 'Headquarter', departmentId: null, departmentName: 'Finance', hireDate: '2025-01-06', active: true, phone: null, email: null, nationalIdMasked: '••••5678', hasLogin: false, activeContract: { id: 'c1', type: 'PERMANENT', startDate: '2025-01-06', endDate: null, grossSalary: '450000.00', active: true } };
const balances = [{ type: 'ANNUAL', year: 2026, entitledDays: '18.0', takenDays: '3.0', remainingDays: '15.0' }];

const renderPage = (ui: React.ReactElement, permissions: string[]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PermissionProvider permissions={permissions as never}>
        <ToastProvider><ConfirmProvider><MemoryRouter>{ui}</MemoryRouter></ConfirmProvider></ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/employees/me')) return { employee: row, today: null, balances };
    if (path.startsWith('/api/v1/employees')) return { data: [row], total: 1, page: 1, pageSize: 25 };
    if (path.startsWith('/api/v1/departments')) return { data: [] };
    if (path.startsWith('/api/v1/leave-requests')) return { data: [{ id: 'l1', employeeId: 'e1', employeeName: 'Aline Uwase', type: 'ANNUAL', fromDate: '2026-12-21', toDate: '2026-12-23', days: '3.0', reason: null, status: 'PENDING', decidedAt: null, decisionNote: null, createdAt: '2026-12-10T00:00:00Z' }] };
    if (path.startsWith('/api/v1/leave-entitlements')) return { data: [] };
    if (path.startsWith('/api/v1/users')) throw new Error('forbidden');
    throw new Error(`unexpected ${path}`);
  });
  apiPost.mockResolvedValue({});
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('HR screens (CMSR-74)', () => {
  it('lists employees with masked data and only offers Add to hr.manage', async () => {
    renderPage(<EmployeesPage />, ['hr.view']);
    expect(await screen.findByText('Aline Uwase')).toBeTruthy();
    expect(screen.getByText('Permanent')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add employee' })).toBeNull();
    cleanup();
    renderPage(<EmployeesPage />, ['hr.manage']);
    expect(await screen.findByRole('button', { name: 'Add employee' })).toBeTruthy();
  });

  it('checks the user in from My HR and shows the leave balance', async () => {
    renderPage(<MyHrPage />, ['hr.self']);
    expect(await screen.findByText('Not checked in yet')).toBeTruthy();
    expect(screen.getByText('15.0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/attendance/check-in', {}));
  });

  it('asks before approving leave, from the Actions menu', async () => {
    renderPage(<LeavePage />, ['hr.manage']);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Approve' }));
    expect(await screen.findByText('Approve?')).toBeTruthy();
    expect(apiPost).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' }).at(-1)!);
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/leave-requests/l1/approve', { note: undefined }));
  });
});
