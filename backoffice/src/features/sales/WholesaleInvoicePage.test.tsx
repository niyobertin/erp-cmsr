// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@cmsr/shared';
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

const { WholesaleInvoicePage } = await import('./WholesaleInvoicePage.js');

const CUSTOMER = '00000000-0000-4000-8000-0000000000c1';
const ITEM = '00000000-0000-4000-8000-000000000001';
const customers = {
  data: [{ id: CUSTOMER, name: 'Big Buyer Ltd', tin: '107397100', isBusiness: false, priceGroup: 2, paymentTermDays: 30 }],
  page: 1,
  pageSize: 100,
  total: 1,
};
const items = { data: [{ id: ITEM, name: 'Sugar 50kg', defaultPrice: '10000.00' }], page: 1, pageSize: 100, total: 1 };
const bootstrap = { paymentMethods: [{ cd: '01', name: 'CASH' }, { cd: '02', name: 'CREDIT' }, { cd: '06', name: 'MOBILE MONEY' }] };
const quote = { totals: { totAmt: '30000.00', totTaxAmt: '4576.27' } };

function renderPage(permissions = ['sales.create']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <PermissionProvider permissions={permissions}>
          <ToastProvider>
            <ConfirmProvider>
              <WholesaleInvoicePage />
            </ConfirmProvider>
          </ToastProvider>
        </PermissionProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

async function fillCart() {
  // The options arrive with the lists; a select cannot take a value before its option exists.
  await screen.findByRole('option', { name: /Big Buyer Ltd/ });
  fireEvent.change(screen.getByLabelText(/^Customer/), { target: { value: CUSTOMER } });
  await screen.findByRole('option', { name: /Sugar 50kg/ });
  fireEvent.change(screen.getByRole('combobox', { name: 'Add item' }), { target: { value: ITEM } });
  fireEvent.change(await screen.findByLabelText('Quantity 1'), { target: { value: '3' } });
  expect(await screen.findByText('30,000.00 RWF')).toBeTruthy();
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  apiPostWithHeaders.mockReset();
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/customers?')) return customers;
    if (path.startsWith('/api/v1/items?')) return items;
    if (path === '/api/v1/pos/bootstrap') return bootstrap;
    throw new Error(`unexpected GET ${path}`);
  });
  apiPost.mockResolvedValue(quote);
  apiPostWithHeaders.mockResolvedValue({ invoice: { id: 'inv-1', invcNo: 77, label: 'NS' } });
});
afterEach(cleanup);

describe('Sales > New invoice, wholesale (CMSR-55)', () => {
  it('shows the customer terms and prices the cart before payment is chosen', async () => {
    renderPage();
    await fillCart();
    expect(screen.getByText(/Payment terms: 30 days/)).toBeTruthy();
    const [path, body] = apiPost.mock.calls.at(-1) as [string, Record<string, unknown>];
    expect(path).toBe('/api/v1/sales/quote');
    expect(body).toMatchObject({ customerId: CUSTOMER, payments: [] });
  });

  it('pays in full with one method by default', async () => {
    renderPage();
    await fillCart();
    fireEvent.click(screen.getByRole('button', { name: 'Sign and create invoice' }));
    await waitFor(() => expect(apiPostWithHeaders).toHaveBeenCalledTimes(1));
    const [path, body] = apiPostWithHeaders.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe('/api/v1/sales/invoices');
    expect(body).toMatchObject({ customerId: CUSTOMER, payments: [{ methodCd: '01', amount: '30000.00' }] });
    expect(await screen.findByText('Invoice 77 signed.', { selector: '[role="status"]' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download A4 invoice' })).toBeTruthy();
  });

  it('puts the unpaid part on credit (02) with the due date from the payment terms', async () => {
    renderPage();
    await fillCart();
    fireEvent.click(screen.getByLabelText(/Sell on credit/));
    fireEvent.change(await screen.findByLabelText('Paid now'), { target: { value: '10000' } });
    expect(await screen.findByText('20,000.00')).toBeTruthy();
    expect(screen.getByText(/Due on \d{4}-\d{2}-\d{2}/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign and create invoice' }));
    await waitFor(() => expect(apiPostWithHeaders).toHaveBeenCalledTimes(1));
    const [, body] = apiPostWithHeaders.mock.calls[0] as [string, { payments: unknown[] }];
    expect(body.payments).toEqual([
      { methodCd: '01', amount: '10000.00' },
      { methodCd: '02', amount: '20000.00' },
    ]);
  });

  it('asks a manager when the credit sale is over the limit, then sends it again with their token', async () => {
    const limit = { customerId: CUSTOMER, limit: '10000.00', outstanding: '0.00', creditAmount: '30000.00', available: '10000.00', noCredit: false };
    apiGet.mockImplementation(async (path: string) => {
      if (path.startsWith('/api/v1/customers/') && path.endsWith('/credit')) return { customerId: CUSTOMER, limit: '10000.00', outstanding: '0.00', available: '10000.00', paymentTermDays: 30 };
      if (path.startsWith('/api/v1/customers?')) return customers;
      if (path.startsWith('/api/v1/items?')) return items;
      if (path === '/api/v1/pos/bootstrap') return bootstrap;
      throw new Error(`unexpected GET ${path}`);
    });
    apiPostWithHeaders
      .mockRejectedValueOnce(new ApiClientError(422, { code: 'CREDIT_LIMIT_EXCEEDED', message: 'over the limit', details: limit }))
      .mockResolvedValueOnce({ invoice: { id: 'inv-2', invcNo: 78, label: 'NS' } });
    apiPost.mockImplementation(async (path: string) => {
      if (path === '/api/v1/auth/override') return { overrideToken: 'T'.repeat(43), expiresAt: '2026-12-14T12:00:00.000Z', managerName: 'Moses Manager' };
      return quote;
    });
    renderPage();
    await fillCart();
    fireEvent.click(screen.getByLabelText(/Sell on credit/));
    // The panel warns before signing: 30,000 on credit is more than the 10,000 available.
    expect(await screen.findByText(/goes over the limit/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign and create invoice' }));

    // The refusal opens the manager dialog instead of a dead end.
    expect(await screen.findByText('Manager approval')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Manager username/), { target: { value: 'manager' } });
    fireEvent.change(screen.getByLabelText(/Manager PIN/), { target: { value: '2468' } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Pays monthly, long-standing customer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(apiPostWithHeaders).toHaveBeenCalledTimes(2));
    const [, first] = apiPostWithHeaders.mock.calls[0] as [string, Record<string, unknown>];
    const [, second] = apiPostWithHeaders.mock.calls[1] as [string, Record<string, unknown>];
    expect(first.overrideToken).toBeUndefined();
    expect(second).toMatchObject({ overrideToken: 'T'.repeat(43), customerId: CUSTOMER, payments: [{ methodCd: '02', amount: '30000.00' }] });
    expect(await screen.findByText('Invoice 78 signed.', { selector: '[role="status"]' })).toBeTruthy();
  });

  it('does not let a user without sales.create open the screen', async () => {
    renderPage(['audit.view']);
    expect(await screen.findByText('You do not have permission to view this page.')).toBeTruthy();
  });
});
