import { jsx as _jsx } from "react/jsx-runtime";
// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { screen } from '@testing-library/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { ReceiptPreview } from './ReceiptPreview.js';
afterEach(cleanup);
describe('ReceiptPreview', () => {
    it('shows the text unchanged, one line per row, and the QR image in place of [QR]', () => {
        const text = 'TOTAL      6340.00\n\n        [QR]\nTHANK YOU';
        render(_jsx(ReceiptPreview, { text: text, qrDataUrl: "data:image/png;base64,AAAA" }));
        const preview = screen.getByTestId('receipt-preview');
        const rows = preview.querySelectorAll('pre');
        expect([...rows].map((row) => row.textContent)).toEqual(['TOTAL      6340.00', ' ', 'THANK YOU']);
        expect(screen.getByAltText('Receipt QR code').getAttribute('src')).toBe('data:image/png;base64,AAAA');
    });
    it('keeps the placeholder line when no image is given', () => {
        render(_jsx(ReceiptPreview, { text: "[QR]" }));
        expect(screen.getByTestId('receipt-preview').textContent).toBe('[QR]');
    });
});
//# sourceMappingURL=ReceiptPreview.test.js.map