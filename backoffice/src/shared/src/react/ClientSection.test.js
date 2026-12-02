import { jsx as _jsx } from "react/jsx-runtime";
// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '../api-client.js';
import { ClientSection, EMPTY_CLIENT, clientSectionToSale } from './ClientSection.js';
afterEach(cleanup);
function Harness({ get, onValue, errors }) {
    const [value, setValue] = useState(EMPTY_CLIENT);
    return (_jsx(ClientSection, { value: value, api: { get }, errors: errors, onChange: (next) => {
            setValue(next);
            onValue(next);
        } }));
}
describe('ClientSection (CMSR-39)', () => {
    it('shows the purchase code only once there is a TIN, and fills the name from RRA', async () => {
        const get = vi.fn().mockResolvedValue({ tin: '100600570', name: 'SAMPLE TAXPAYER LTD', status: 'A', province: null, district: null, sector: null, location: null });
        const onValue = vi.fn();
        render(_jsx(Harness, { get: get, onValue: onValue }));
        expect(screen.queryByLabelText('Purchase code')).toBeNull();
        fireEvent.change(screen.getByLabelText('Buyer TIN'), { target: { value: '100-600-570' } });
        expect(screen.getByLabelText('Purchase code')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Check with RRA' }));
        expect((await screen.findByRole('status')).textContent).toContain('Active at RRA');
        expect(screen.getByLabelText('Buyer name').value).toBe('SAMPLE TAXPAYER LTD');
        fireEvent.change(screen.getByLabelText('Purchase code'), { target: { value: 'ab-12cd9' } });
        const last = onValue.mock.calls.at(-1)[0];
        expect(clientSectionToSale(last)).toEqual({ customerId: undefined, custTin: '100600570', custName: 'SAMPLE TAXPAYER LTD', custMobile: undefined, purchaseCode: 'ab12cd' });
    });
    it('shows a discarded TIN and inline API errors', async () => {
        const get = vi.fn().mockRejectedValue(new ApiClientError(422, { code: 'TAXPAYER_DISCARDED', message: 'x' }));
        render(_jsx(Harness, { get: get, onValue: () => { }, errors: { purchaseCode: 'This purchase code has already been used.' } }));
        fireEvent.change(screen.getByLabelText('Buyer TIN'), { target: { value: '100000003' } });
        fireEvent.click(screen.getByRole('button', { name: 'Check with RRA' }));
        await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Discarded'));
        expect(screen.getByRole('alert').textContent).toContain('already been used');
    });
    it('picks a saved customer from the search', async () => {
        const customer = { id: 'c1', custNo: '000000001', tin: '107397100', name: 'ERIRWANDA', mobile: '0788000111', isBusiness: true };
        const get = vi.fn().mockResolvedValue({ data: [customer], page: 1, pageSize: 5, total: 1 });
        const onValue = vi.fn();
        render(_jsx(Harness, { get: get, onValue: onValue }));
        fireEvent.change(screen.getByLabelText('Find customer'), { target: { value: 'erir' } });
        fireEvent.click(await screen.findByRole('option'));
        const last = onValue.mock.calls.at(-1)[0];
        expect(last.customer?.id).toBe('c1');
        expect(last.custMobile).toBe('0788000111');
        expect(screen.queryByLabelText('Buyer TIN')).toBeNull();
        expect(screen.getByLabelText('Purchase code')).toBeTruthy();
    });
});
//# sourceMappingURL=ClientSection.test.js.map