// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter } from 'react-router-dom';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog.js';
import { ToastProvider } from '../../components/ui/Toast.js';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPostWithHeaders = vi.hoisted(() => vi.fn());

vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: apiPost, postWithHeaders: apiPostWithHeaders, put: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../../lib/download.js', () => ({ downloadInvoicePdf: vi.fn(), downloadFile: vi.fn() }));

const { SalesOrdersPage } = await import('./SalesOrdersPage.js');

const CUSTOMER = '00000000-0000-4000-8000-0000000000c1';
const ITEM = '00000000-0000-4000-8000-000000000001';
const order = (status: string, extra: Record<string, unknown> = {}) => ({
  id: 'order-1',
  soNo: 12,
  branchId: 'branch-1',
  customerId: CUSTOMER,
  customerName: 'Big Buyer Ltd',
  customerTin: '107397100',
  status,
  notes: 'Deliver Monday',
  invoiceId: null,
  invoiceNo: null,
  lineCount: 1,
  estimatedTotal: '30000.00',
  confirmedAt: status === 'DRAFT' ? null : '2026-12-01T10:00:00.000Z',
  createdAt: '2026-12-01T09:00:00.000Z',
  createdBy: 'Aline Admin',
  lines: [{ lineNo: 1, itemId: ITEM, itemCd: 'RW2NTU0000001', itemName: 'Sugar 50kg', qty: '3.000', unitPrice: '10000.00', discountRate: '0.00' }],
  ...extra,
});
let current = order('DRAFT');

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <PermissionProvider permissions={['sales.create']}>
          <ToastProvider>
            <ConfirmProvider>
              <SalesOrdersPage />
            </ConfirmProvider>
          </ToastProvider>
        </PermissionProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPostWithHeaders.mockReset();
  current = order('DRAFT');
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/sales-orders?')) return { data: [current], page: 1, pageSize: 25, total: 1 };
    if (path.startsWith('/api/v1/sales-orders/')) return current;
    if (path.startsWith('/api/v1/customers?'))
      return { data: [{ id: CUSTOMER, name: 'Big Buyer Ltd', tin: '107397100', isBusiness: false, priceGroup: null, paymentTermDays: 30 }], page: 1, pageSize: 100, total: 1 };
    if (path.startsWith('/api/v1/items?')) return { data: [], page: 1, pageSize: 100, total: 0 };
    if (path === '/api/v1/pos/bootstrap') return { paymentMethods: [{ cd: '01', name: 'CASH' }, { cd: '02', name: 'CREDIT' }] };
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Sales > Sales orders (CMSR-55)', () => {
  it('lists orders with their status and the no-reservation note', async () => {
    renderPage();
    expect(await screen.findByText('SO 12')).toBeTruthy();
    expect(screen.getByText('Big Buyer Ltd')).toBeTruthy();
    // "Draft" is also an option of the status filter, so look inside the order's row.
    expect(screen.getByText('SO 12').closest('tr')!.textContent).toContain('Draft');
    expect(screen.getByText(/does not reserve stock/)).toBeTruthy();
  });

  it('confirms a draft order', async () => {
    apiPost.mockImplementation(async (path: string) => {
      expect(path).toBe('/api/v1/sales-orders/order-1/confirm');
      current = order('CONFIRMED');
      return current;
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm order' }));
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('button', { name: 'Create invoice' })).toBeTruthy();
  });

  it('invoices a confirmed order, putting the unpaid part on credit (02)', async () => {
    current = order('CONFIRMED');
    apiPost.mockResolvedValue({ totals: { totAmt: '30000.00', totTaxAmt: '4576.27' } });
    apiPostWithHeaders.mockResolvedValue({ order: order('INVOICED'), invoice: { id: 'inv-1', invcNo: 77, label: 'NS' } });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Open' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create invoice' }));
    // The exact total with VAT comes from a quote of the order's lines, at the agreed prices.
    expect(await screen.findByText('Payment')).toBeTruthy();
    const [quotePath, quoteBody] = apiPost.mock.calls[0] as [string, { lines: { unitPrice: string }[] }];
    expect(quotePath).toBe('/api/v1/sales/quote');
    expect(quoteBody.lines[0]!.unitPrice).toBe('10000.00');

    fireEvent.click(screen.getByLabelText(/Sell on credit/));
    fireEvent.change(await screen.findByLabelText('Paid now'), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign and create invoice' }));
    await waitFor(() => expect(apiPostWithHeaders).toHaveBeenCalledTimes(1));
    const [path, body, headers] = apiPostWithHeaders.mock.calls[0] as [string, { payments: unknown[] }, Record<string, string>];
    expect(path).toBe('/api/v1/sales-orders/order-1/invoice');
    expect(body.payments).toEqual([
      { methodCd: '01', amount: '5000.00' },
      { methodCd: '02', amount: '25000.00' },
    ]);
    expect(headers['Idempotency-Key']).toMatch(/[0-9a-f-]{36}/);
  });
});
