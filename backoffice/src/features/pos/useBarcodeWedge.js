import { useEffect, useRef } from 'react';
/** Keys typed this close together come from a scanner, not a person. */
export const WEDGE_MAX_GAP_MS = 50;
export const WEDGE_MIN_LENGTH = 4;
/**
 * Keyboard-wedge barcode scanners type the code very fast and press Enter (CMSR-49). This listens on
 * the whole window: a burst of ≥ 4 characters with < 50 ms between keys, ended by Enter, is a scan.
 * Typing in a normal input is left alone unless the input opts in with data-barcode="true" (the till's
 * search box) — so the cashier can type quantities and names freely.
 */
export function useBarcodeWedge(onScan, enabled = true) {
    const buffer = useRef('');
    const last = useRef(0);
    const callback = useRef(onScan);
    callback.current = onScan;
    useEffect(() => {
        if (!enabled)
            return;
        const onKey = (event) => {
            const target = event.target;
            const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
            if (typing && target.dataset.barcode !== 'true')
                return;
            const now = event.timeStamp || performance.now();
            if (now - last.current > WEDGE_MAX_GAP_MS)
                buffer.current = '';
            last.current = now;
            if (event.key === 'Enter') {
                const code = buffer.current;
                buffer.current = '';
                if (code.length >= WEDGE_MIN_LENGTH) {
                    event.preventDefault();
                    callback.current(code);
                }
                return;
            }
            if (event.key.length === 1)
                buffer.current += event.key;
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [enabled]);
}
//# sourceMappingURL=useBarcodeWedge.js.map