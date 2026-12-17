// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { ToastProvider } from '../../components/ui/Toast.js';

import { choose } from '../../test/choose.js';
const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, put: vi.fn(), postWithHeaders: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));

const { BackupsPage } = await import('./BackupsPage.js');
const { AuditOverviewPage, AuditTablesPage } = await import('../audit-data/AuditPages.js');

const run = (overrides: Record<string, unknown> = {}) => ({
  id: 'r1', kind: 'BACKUP', status: 'OK', trigger: 'SCHEDULE', startedAt: '2026-12-14T00:10:00.000Z', finishedAt: '2026-12-14T00:10:09.000Z',
  fileName: 'nightly-20261214T001000Z-abc123.cmsrbk', sizeBytes: 2_400_000, sha256: 'a'.repeat(64), offsiteStatus: 'OK', detail: null, error: null, ...overrides,
});
const status = (overrides: Record<string, unknown> = {}) => ({
  offsiteConfigured: true, retentionDays: 30, lastBackup: run(), lastRestoreTest: run({ id: 'r2', kind: 'RESTORE_TEST', detail: { tables: 90, rows: 1200, liveTables: 90 }, fileName: null, sizeBytes: null, offsiteStatus: null }),
  runs: [run(), run({ id: 'r3', kind: 'RESTORE_TEST', detail: { tables: 90, rows: 1200, liveTables: 90 }, fileName: null, sizeBytes: null, offsiteStatus: null }), run({ id: 'r2', kind: 'RESTORE_TEST', status: 'FAILED', error: 'pg_restore exited with code 1', fileName: null, sizeBytes: null, offsiteStatus: null })], ...overrides,
});

function renderPage(page: JSX.Element, permissions: string[]) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PermissionProvider permissions={permissions}>
        <ToastProvider>{page}</ToastProvider>
      </PermissionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiGet.mockImplementation(async (path: string) => {
    if (path === '/api/v1/backups') return status();
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Settings > Backups (CMSR-82)', () => {
  it('shows the last backup and restore test, the off-site state and the history with failures', async () => {
    renderPage(<BackupsPage />, ['settings.manage']);
    expect(await screen.findByText('Off-site copy is on.')).toBeTruthy();
    expect(screen.getByText('nightly-20261214T001000Z-abc123.cmsrbk')).toBeTruthy();
    expect(screen.getByText('pg_restore exited with code 1')).toBeTruthy();
    expect(screen.getByText('2.4 MB')).toBeTruthy();
    expect(screen.getByText('90 tables restored, 1200 key rows')).toBeTruthy();
  });

  it('warns when no off-site folder is configured and starts a backup on request', async () => {
    apiGet.mockImplementation(async () => status({ offsiteConfigured: false }));
    apiPost.mockResolvedValue(run({ trigger: 'MANUAL' }));
    renderPage(<BackupsPage />, ['settings.manage']);
    expect(await screen.findByText(/No off-site folder is set/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledWith('/api/v1/backups/run', {}));
  });

  it('is read only for the auditor', async () => {
    renderPage(<BackupsPage />, ['audit.view']);
    await screen.findByText('Off-site copy is on.');
    expect(screen.queryByRole('button', { name: 'Back up now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Test restore now' })).toBeNull();
  });
});

describe('Audit overview and data tables (CMSR-82)', () => {
  it('shows the configuration read-only', async () => {
    apiGet.mockImplementation(async () => ({
      generatedAt: '2026-12-14T10:00:00.000Z', company: { tin: '123456789', legalName: 'Acme Ltd', tradeName: 'Acme', vatRegistered: true, currency: 'RWF' }, version: { cis: 'ERP-CMSR', software: '1.0.0' },
      settings: [{ key: 'receiptWidth', value: 80 }], taxRates: [{ code: 'B', name: 'B', rate: '18.00' }], branches: [{ id: 'b1', bhfId: '00', name: 'Head office', isHq: true, active: true }],
      devices: [{ id: 'd1', branchName: 'Head office', deviceSerial: 'SER1', sdcId: 'SDC1', mrcNo: 'MRC1', environment: 'TEST', initialized: true, active: true }],
      roles: [{ name: 'Auditor', permissions: ['audit.view', 'reports.all'], users: 2 }], journal: { devices: 1, entries: 42 }, backups: { lastBackupAt: null, lastBackupOk: null, lastRestoreTestAt: null, lastRestoreTestOk: null },
    }));
    renderPage(<AuditOverviewPage />, ['audit.view']);
    expect(await screen.findByText('receiptWidth')).toBeTruthy();
    expect(screen.getByText('audit.view, reports.all')).toBeTruthy();
    expect(screen.getByText('42 entries on 1 device')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull(); // nothing to click: it cannot change anything
  });

  it('lists the tables, shows rows and which columns are hidden', async () => {
    apiGet.mockImplementation(async (path: string) =>
      path === '/api/v1/audit/tables'
        ? { data: [{ name: 'User', rows: 2 }] }
        : { name: 'User', columns: ['id', 'passwordHash'], rows: [{ id: 'u1', passwordHash: '••••' }], page: 1, pageSize: 50, total: 1, masked: ['passwordHash'] },
    );
    renderPage(<AuditTablesPage />, ['audit.view']);
    choose(await screen.findByLabelText('Choose a table'), 'User');
    expect(await screen.findByText('u1')).toBeTruthy();
    expect(screen.getByText('••••')).toBeTruthy();
    expect(screen.getByText(/Hidden columns: passwordHash/)).toBeTruthy();
  });
});
