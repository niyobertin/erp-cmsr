import { jsx as _jsx } from "react/jsx-runtime";
import { useLayoutEffect, useRef, useState } from 'react';
/**
 * Text that shrinks until it fits its box (no clipping, no wrapping). Used for totals: any amount,
 * e.g. RWF 99,999,999,999.99 (RRA #19), always shows in full.
 */
export function FitText({ children, max = 40, min = 14, className, testId }) {
    const box = useRef(null);
    const [size, setSize] = useState(max);
    useLayoutEffect(() => {
        const element = box.current;
        if (!element)
            return;
        const fit = () => {
            let next = max;
            element.style.fontSize = `${next}px`;
            while (next > min && element.scrollWidth > element.clientWidth) {
                next -= 1;
                element.style.fontSize = `${next}px`;
            }
            setSize(next);
        };
        fit();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
        observer?.observe(element);
        return () => observer?.disconnect();
    }, [children, max, min]);
    return (_jsx("span", { ref: box, className: className, style: { fontSize: size, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden' }, "data-testid": testId, "data-font-size": size, children: children }));
}
//# sourceMappingURL=FitText.js.map