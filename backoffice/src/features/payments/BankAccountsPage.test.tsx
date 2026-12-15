// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, within, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPatch = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, put: vi.fn(), patch: apiPatch, postWithHeaders: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../../lib/download.js', () => ({ downloadFile: vi.fn(), downloadInvoicePdf: vi.fn() }));

const { BankAccountsPage } = await import('./BankAccountsPage.js');

const account = { id: 'b1', name: 'BK Main', bankName: 'Bank of Kigali', accountId: '1110', active: true, createdAt: '2026-12-01T10:00:00.000Z' };

function renderPage(permissions: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>
          <ConfirmProvider>
            <BankAccountsPage />
          </ConfirmProvider>
        </ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPatch.mockReset();
  apiGet.mockResolvedValue({ data: [account] });
});
afterEach(cleanup);

describe('Settings > Bank accounts (CMSR-70)', () => {
  it('lists accounts and creates one with the shared validation', async () => {
    apiPost.mockResolvedValue({ ...account, id: 'b2', name: 'BPR Savings' });
    renderPage(['accounting.manage']);
    expect(await screen.findByText('BK Main')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add bank account' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(apiPost).not.toHaveBeenCalled();
    expect((await screen.findAllByText('Enter a name')).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'BPR Savings' } });
    fireEvent.change(screen.getByLabelText(/^Bank/), { target: { value: 'BPR' } });
    fireEvent.change(screen.getByLabelText(/^Ledger account/), { target: { value: '1120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/bank-accounts', { name: 'BPR Savings', bankName: 'BPR', accountId: '1120' }));
  });

  it('deactivates instead of deleting', async () => {
    apiPatch.mockResolvedValue({ ...account, active: false });
    renderPage(['accounting.manage']);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    expect(apiPatch).not.toHaveBeenCalled(); // it asks first
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(apiPatch).toHaveBeenCalledWith('/api/v1/bank-accounts/b1/active', { active: false }));
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
  });

  it('is read-only for a user without accounting.manage', async () => {
    renderPage(['audit.view']);
    expect(await screen.findByText('BK Main')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add bank account' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull();
  });
});
