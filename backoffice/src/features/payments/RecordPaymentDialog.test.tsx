// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.hoisted(() => vi.fn());
const apiPostWithHeaders = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { get: apiGet, post: vi.fn(), postWithHeaders: apiPostWithHeaders, put: vi.fn(), patch: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));
vi.mock('../../lib/download.js', () => ({ downloadFile: vi.fn(), downloadInvoicePdf: vi.fn() }));

const { RecordPaymentDialog } = await import('./RecordPaymentDialog.js');

const PARTY = '00000000-0000-4000-8000-0000000000c1';
const DOC_A = '00000000-0000-4000-8000-0000000000a1';
const DOC_B = '00000000-0000-4000-8000-0000000000a2';
const open = {
  partyType: 'CUSTOMER',
  partyId: PARTY,
  partyName: 'Big Buyer Ltd',
  credit: '0.00',
  documents: [
    { documentId: DOC_A, reference: 'NS 12', date: '2026-11-01', dueDate: '2026-12-01', total: '10000.00', openBalance: '10000.00', overdue: true },
    { documentId: DOC_B, reference: 'NS 15', date: '2026-12-01', dueDate: '2027-01-01', total: '20000.00', openBalance: '20000.00', overdue: false },
  ],
};

function renderDialog(onRecorded = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RecordPaymentDialog partyType="CUSTOMER" partyId={PARTY} onClose={() => undefined} onRecorded={onRecorded} />
    </QueryClientProvider>,
  );
  return onRecorded;
}

beforeEach(() => {
  apiGet.mockReset();
  apiPostWithHeaders.mockReset();
  apiGet.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/v1/payments/open-documents')) return open;
    if (path === '/api/v1/pos/bootstrap') return { paymentMethods: [{ cd: '01', name: 'CASH' }, { cd: '02', name: 'CREDIT' }, { cd: '06', name: 'MOBILE MONEY' }] };
    if (path.startsWith('/api/v1/bank-accounts')) return { data: [{ id: '00000000-0000-4000-8000-0000000000b1', name: 'BK Main', bankName: 'Bank of Kigali', accountId: '1110', active: true }] };
    throw new Error(`unexpected GET ${path}`);
  });
});
afterEach(cleanup);

describe('Record payment (CMSR-70)', () => {
  it('lists the open documents and allocates oldest first, showing the rest as customer credit', async () => {
    renderDialog();
    expect(await screen.findByText('NS 12')).toBeTruthy();
    expect(screen.getByText('Overdue')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '25000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Allocate oldest first' }));
    expect((screen.getByLabelText('Allocate NS 12') as HTMLInputElement).value).toBe('10000.00');
    expect((screen.getByLabelText('Allocate NS 15') as HTMLInputElement).value).toBe('15000.00');
    // 25,000 paid, 25,000 allocated: nothing left over.
    expect(screen.getByText('Kept as customer credit').nextSibling?.textContent).toBe('0.00');
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '40000' } });
    expect(screen.getByText('Kept as customer credit').nextSibling?.textContent).toBe('15,000.00');
  });

  it('blocks an allocation above the open balance and allocations above the payment', async () => {
    renderDialog();
    await screen.findByText('NS 12');
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText('Allocate NS 12'), { target: { value: '10000.01' } });
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(
      expect.arrayContaining(['More than is still owed on this document.', 'The allocations are more than the amount paid.']),
    );
    expect((screen.getByRole('button', { name: 'Record payment' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('records the payment with its allocations, method and bank account, and offers no credit method', async () => {
    apiPostWithHeaders.mockResolvedValue({ id: 'p1', paymentNo: 4 });
    const onRecorded = renderDialog();
    await screen.findByText('NS 12');
    // Credit (02) is never a way to pay.
    expect(screen.queryByRole('option', { name: 'CREDIT' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '30000' } });
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: '06' } });
    fireEvent.change(screen.getByLabelText('Bank account'), { target: { value: '00000000-0000-4000-8000-0000000000b1' } });
    fireEvent.change(screen.getByLabelText(/^Reference/), { target: { value: 'MoMo 8841' } });
    fireEvent.click(screen.getByRole('button', { name: 'Allocate oldest first' }));
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    await waitFor(() => expect(apiPostWithHeaders).toHaveBeenCalledTimes(1));
    const [path, body, headers] = apiPostWithHeaders.mock.calls[0] as [string, Record<string, unknown>, Record<string, string>];
    expect(path).toBe('/api/v1/payments');
    expect(body).toMatchObject({
      partyType: 'CUSTOMER',
      partyId: PARTY,
      methodCd: '06',
      bankAccountId: '00000000-0000-4000-8000-0000000000b1',
      amount: '30000',
      reference: 'MoMo 8841',
      allocations: [{ documentId: DOC_A, amount: '10000.00' }, { documentId: DOC_B, amount: '20000.00' }],
    });
    expect(headers['Idempotency-Key']).toMatch(/[0-9a-f-]{36}/);
    await waitFor(() => expect(onRecorded).toHaveBeenCalledWith({ id: 'p1', paymentNo: 4 }));
  });
});
