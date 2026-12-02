import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
/** Click-to-open panel anchored to its trigger; closes on outside click or Escape. */
export function Popover({ trigger, children, align = 'right', className, }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    useEffect(() => {
        if (!open)
            return;
        const onPointer = (event) => {
            if (ref.current && !ref.current.contains(event.target))
                setOpen(false);
        };
        const onKey = (event) => event.key === 'Escape' && setOpen(false);
        document.addEventListener('mousedown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);
    return (_jsxs("div", { ref: ref, className: "relative", children: [trigger({ open, toggle: () => setOpen((value) => !value) }), open && (_jsx("div", { className: clsx('absolute z-40 mt-2 origin-top rounded-xl border border-slate-200 bg-white shadow-pop motion-safe:animate-pop-in', align === 'right' ? 'right-0' : 'left-0', className), children: children(() => setOpen(false)) }))] }));
}
/** How long the exit animation runs before the dialog unmounts (matches animate-dialog-out). */
const EXIT_MS = 160;
/**
 * Modal dialog with enter/exit animations (backdrop fades, panel scales up from slightly below).
 * Users who prefer reduced motion get no animation (motion-safe:). While closing, the last content
 * stays on screen so the exit animation can play even if the parent already cleared its data.
 */
export function Dialog({ open, onClose, title, children, className, }) {
    const [mounted, setMounted] = useState(open);
    const [closing, setClosing] = useState(false);
    const lastChildren = useRef(children);
    if (open)
        lastChildren.current = children;
    useEffect(() => {
        if (open) {
            setMounted(true);
            setClosing(false);
            return;
        }
        if (!mounted)
            return;
        setClosing(true);
        const timer = setTimeout(() => {
            setMounted(false);
            setClosing(false);
        }, EXIT_MS);
        return () => clearTimeout(timer);
    }, [open, mounted]);
    useEffect(() => {
        if (!open)
            return;
        const onKey = (event) => event.key === 'Escape' && onClose();
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open, onClose]);
    if (!mounted && !open)
        return null;
    return createPortal(_jsx("div", { className: clsx('fixed inset-0 z-50 flex items-start justify-center bg-slate-950/40 p-4 pt-[12vh] backdrop-blur-sm', closing
            ? 'pointer-events-none motion-safe:animate-overlay-out'
            : 'motion-safe:animate-overlay-in'), onMouseDown: onClose, children: _jsxs("div", { role: "dialog", "aria-modal": "true", "aria-label": title, className: clsx('w-full max-w-lg rounded-2xl bg-white shadow-pop', closing ? 'motion-safe:animate-dialog-out' : 'motion-safe:animate-dialog-in', className), onMouseDown: (event) => event.stopPropagation(), children: [title && (_jsxs("div", { className: "flex items-center justify-between border-b border-slate-100 px-5 py-4", children: [_jsx("h2", { className: "text-base font-semibold", children: title }), _jsx("button", { type: "button", "aria-label": "Close", onClick: onClose, className: "rounded-md p-1 text-slate-500 transition hover:bg-slate-100", children: _jsx(X, { className: "h-4 w-4" }) })] })), open ? children : lastChildren.current] }) }), document.body);
}
//# sourceMappingURL=Popover.js.map