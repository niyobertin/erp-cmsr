import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBarcodeWedge } from './useBarcodeWedge.js';
function Harness({ onScan }) {
    useBarcodeWedge(onScan);
    return (_jsxs(_Fragment, { children: [_jsx("input", { "aria-label": "name" }), _jsx("input", { "aria-label": "search", "data-barcode": "true" })] }));
}
/** Dispatches keys with explicit timestamps (scanner = a few ms apart, person = slow). */
function type(target, text, gapMs, start = 1000) {
    [...text, 'Enter'].forEach((key, index) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        Object.defineProperty(event, 'timeStamp', { value: start + index * gapMs });
        target.dispatchEvent(event);
    });
}
afterEach(cleanup);
describe('useBarcodeWedge (keyboard-wedge scanner)', () => {
    it('reports a fast burst ending with Enter as a scan', () => {
        const onScan = vi.fn();
        render(_jsx(Harness, { onScan: onScan }));
        type(document.body, '6001001', 8);
        expect(onScan).toHaveBeenCalledWith('6001001');
    });
    it('ignores slow typing and short bursts', () => {
        const onScan = vi.fn();
        render(_jsx(Harness, { onScan: onScan }));
        type(document.body, '6001001', 120);
        type(document.body, '12', 5, 5000);
        expect(onScan).not.toHaveBeenCalled();
    });
    it('leaves normal inputs alone but listens in the search box', () => {
        const onScan = vi.fn();
        const { getByLabelText } = render(_jsx(Harness, { onScan: onScan }));
        type(getByLabelText('name'), '6001001', 5);
        expect(onScan).not.toHaveBeenCalled();
        type(getByLabelText('search'), '6001002', 5, 9000);
        expect(onScan).toHaveBeenCalledWith('6001002');
    });
});
//# sourceMappingURL=useBarcodeWedge.test.js.map