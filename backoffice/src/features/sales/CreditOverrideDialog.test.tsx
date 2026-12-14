// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@cmsr/shared';

const apiPost = vi.hoisted(() => vi.fn());
vi.mock('../../lib/api.js', () => ({
  api: { post: apiPost, get: vi.fn() },
  session: { getAccessToken: () => 'token', getBranchId: () => 'branch-1' },
}));

const { CreditOverrideDialog } = await import('./CreditOverrideDialog.js');
const { creditLimitDetails } = await import('./creditOverride.js');

const CUSTOMER = '00000000-0000-4000-8000-0000000000c1';
const details = { customerId: CUSTOMER, limit: '50000.00', outstanding: '30000.00', creditAmount: '30000.00', available: '20000.00', noCredit: false };

// A block, not an arrow returning the mock: vitest would run a returned function as a teardown.
beforeEach(() => {
  apiPost.mockReset();
});
afterEach(cleanup);

const fill = (username: string, pin: string, reason: string) => {
  fireEvent.change(screen.getByLabelText(/Manager username/), { target: { value: username } });
  fireEvent.change(screen.getByLabelText(/Manager PIN/), { target: { value: pin } });
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: reason } });
};

describe('Manager approval dialog (CMSR-40)', () => {
  it('shows the limit, outstanding and available credit, and the amount of this sale', () => {
    render(<CreditOverrideDialog details={details} onApproved={() => undefined} onClose={() => undefined} />);
    expect(screen.getByText('50,000.00')).toBeTruthy();
    expect(screen.getByText('20,000.00')).toBeTruthy();
    expect(screen.getAllByText('30,000.00').length).toBe(2);
  });

  it('says there is no credit at all when the limit is 0', () => {
    render(<CreditOverrideDialog details={{ ...details, limit: '0.00', available: '0.00', noCredit: true }} onApproved={() => undefined} onClose={() => undefined} />);
    expect(screen.getByText(/no credit limit, so no credit is allowed/)).toBeTruthy();
  });

  it('checks the form before calling the API', () => {
    render(<CreditOverrideDialog details={details} onApproved={() => undefined} onClose={() => undefined} />);
    fill('', '12', 'ok');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(apiPost).not.toHaveBeenCalled();
    expect(screen.getByText('Enter the manager username')).toBeTruthy();
    expect(screen.getByText('PIN must be 4-6 digits')).toBeTruthy();
  });

  it('sends the manager, PIN, reason and customer, and hands back the single-use token', async () => {
    apiPost.mockResolvedValue({ overrideToken: 'T'.repeat(43), expiresAt: '2026-12-14T12:00:00.000Z', managerName: 'Moses Manager' });
    const onApproved = vi.fn();
    render(<CreditOverrideDialog details={details} onApproved={onApproved} onClose={() => undefined} />);
    fill('manager', '2468', 'Pays monthly, long-standing customer');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(onApproved).toHaveBeenCalledWith('T'.repeat(43), 'Moses Manager'));
    expect(apiPost).toHaveBeenCalledWith('/api/v1/auth/override', {
      managerUsername: 'manager',
      pin: '2468',
      reason: 'Pays monthly, long-standing customer',
      customerId: CUSTOMER,
    });
  });

  it('shows a wrong PIN and clears the PIN field', async () => {
    apiPost.mockRejectedValue(new ApiClientError(401, { code: 'MANAGER_CREDENTIALS_INVALID', message: 'Invalid manager username or PIN' }));
    const onApproved = vi.fn();
    render(<CreditOverrideDialog details={details} onApproved={onApproved} onClose={() => undefined} />);
    fill('manager', '0000', 'Pays monthly, long-standing customer');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Invalid manager username or PIN')).toBeTruthy();
    expect(onApproved).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/Manager PIN/) as HTMLInputElement).value).toBe('');
  });
});

describe('creditLimitDetails', () => {
  it('reads the details of a CREDIT_LIMIT_EXCEEDED error and ignores every other error', () => {
    expect(creditLimitDetails(new ApiClientError(422, { code: 'CREDIT_LIMIT_EXCEEDED', message: 'x', details }))).toEqual(details);
    expect(creditLimitDetails(new ApiClientError(422, { code: 'PAYMENT_TOO_LOW', message: 'x', details }))).toBeNull();
    expect(creditLimitDetails(new Error('boom'))).toBeNull();
    expect(creditLimitDetails(new ApiClientError(422, { code: 'CREDIT_LIMIT_EXCEEDED', message: 'x' }))).toBeNull();
  });
});
