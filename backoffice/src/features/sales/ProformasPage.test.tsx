// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CreatedProformaDto,
  CustomerListDto,
  ItemListDto,
  PosBootstrapDto,
  ProformaDetailDto,
  ProformaListDto,
} from '@cmsr/shared';
import { PermissionProvider } from '@cmsr/shared/react';
import { MemoryRouter } from 'react-router-dom';

const apiGet = vi.hoisted(() => vi.fn());
const apiPostWithHeaders = vi.hoisted(() => vi.fn());

vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, postWithHeaders: apiPostWithHeaders, post: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));

const { ProformasPage } = await import('./ProformasPage.js');

const itemList: ItemListDto = {
  data: [
    {
      id: '00000000-0000-4000-8000-000000000001',
      itemCd: 'RW2NTU0000001',
      itemClsCd: '5059690800',
      itemTyCd: 'FINISHED_PRODUCT',
      name: 'Coffee',
      standardName: null,
      categoryId: null,
      originCountry: 'RW',
      pkgUnitCd: 'NT',
      qtyUnitCd: 'U',
      taxTyCd: 'B',
      barcode: null,
      batchNo: null,
      defaultPrice: '1500.00',
      priceL1: null,
      priceL2: null,
      priceL3: null,
      priceL4: null,
      priceL5: null,
      costPrice: '1000.00',
      safetyQty: null,
      trackExpiry: false,
      insuranceApplicable: false,
      active: true,
      syncStatus: 'SENT',
      syncError: null,
      locked: false,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
  ],
  page: 1,
  pageSize: 100,
  total: 1,
};
const customers: CustomerListDto = { data: [], page: 1, pageSize: 100, total: 0 };
const proformaList: ProformaListDto = { data: [], page: 1, pageSize: 25, total: 0 };
const bootstrap: PosBootstrapDto = {
  generatedAt: '2026-12-01T10:00:00Z',
  company: { tradeName: 'Kigali Mart', tin: '999991130' },
  branch: { id: 'branch-1', name: 'Main', bhfId: '00', topMessage: null, bottomMessage: null },
  cashier: { id: 'user-1', username: 'cashier', fullName: 'Cashier' },
  items: [],
  categories: [],
  paymentMethods: [{ cd: '01', name: 'CASH' }],
  taxRates: [{ code: 'B', rate: '18.00' }],
  settings: { receiptWidth: 80, maxLineDiscountPct: 0, requireMobileWithoutTin: false },
  canOverridePrice: false,
};
const created: CreatedProformaDto = {
  invoice: {
    id: 'proforma-1',
    invcNo: 45,
    branchId: 'branch-1',
    deviceId: 'device-1',
    salesType: 'PROFORMA',
    receiptType: 'SALE',
    label: 'PS',
    originalInvoiceId: null,
    status: 'APPROVED',
    customerId: null,
    custTin: null,
    custName: null,
    custMobile: null,
    purchaseCode: null,
    paymentTypeCd: null,
    dueDate: null,
    openBalance: '0.00',
    salesDate: '2026-12-01',
    confirmedAt: '2026-12-01T10:00:00.000Z',
    totals: {
      totItemCnt: 1,
      taxblAmtA: '0.00',
      taxblAmtB: '1500.00',
      taxblAmtC: '0.00',
      taxblAmtD: '0.00',
      taxRtA: '0.00',
      taxRtB: '18.00',
      taxRtC: '0.00',
      taxRtD: '0.00',
      taxAmtA: '0.00',
      taxAmtB: '228.81',
      taxAmtC: '0.00',
      taxAmtD: '0.00',
      totTaxblAmt: '1500.00',
      totTaxAmt: '228.81',
      totAmt: '1500.00',
      totDiscount: '0.00',
    },
    rraResultCd: null,
    rraResultMsg: null,
    remark: null,
    issuedBy: 'Cashier',
    printedAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    lines: [],
    payments: [],
    signature: null,
    journalEntryId: '1',
    receiptText: 'PROFORMA\nTHIS IS NOT AN OFFICIAL RECEIPT',
    validUntil: '2026-12-31',
    proformaStatus: 'OPEN',
    convertedInvoiceId: null,
  },
  receiptText: 'PROFORMA\nTHIS IS NOT AN OFFICIAL RECEIPT',
  receiptHtml: '',
  change: '0.00',
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <PermissionProvider permissions={['sales.create']}>
          <ProformasPage />
        </PermissionProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  apiPostWithHeaders.mockResolvedValue(created);
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/proformas?')) return proformaList;
    if (path.startsWith('/api/v1/proformas/')) return created.invoice as ProformaDetailDto;
    if (path.startsWith('/api/v1/items?')) return itemList;
    if (path.startsWith('/api/v1/customers?')) return customers;
    if (path === '/api/v1/pos/bootstrap') return bootstrap;
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Sales > Proformas (CMSR-54)', () => {
  it('creates a signed proforma from a customer-ready item form and shows the PS preview', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'New proforma' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Add an item' }), {
      target: { value: '00000000-0000-4000-8000-000000000001' },
    });
    fireEvent.change(await screen.findByLabelText('Quantity 1'), { target: { value: '2' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'New proforma' }).at(-1)!);

    await waitFor(() => expect(apiPostWithHeaders).toHaveBeenCalledTimes(1));
    const [path, body] = apiPostWithHeaders.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe('/api/v1/proformas');
    expect(body).toMatchObject({
      validUntil: expect.any(String),
      lines: [{ itemId: '00000000-0000-4000-8000-000000000001', qty: '2', discountRate: 0 }],
    });
    expect(body).not.toHaveProperty('payments');
    expect(await screen.findByText('Signed just now')).toBeTruthy();
    expect(screen.getByText('PROFORMA')).toBeTruthy();
  });
});
