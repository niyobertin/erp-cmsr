import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { AlertTriangle } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { en } from '../../i18n/en.js';
import { Button } from './Button.js';
import { ConfirmContext } from './feedback.js';
import { Dialog } from './Popover.js';
/**
 * Confirmation modal for anything that deletes, removes or switches something off.
 * `const confirm = useConfirm(); if (!(await confirm({...}))) return;`
 */
export function ConfirmProvider({ children }) {
    const [pending, setPending] = useState(null);
    const [open, setOpen] = useState(false);
    const current = useRef(null);
    const confirm = useCallback((options) => new Promise((resolve) => {
        current.current?.resolve(false);
        const next = { ...options, resolve };
        current.current = next;
        setPending(next);
        setOpen(true);
    }), []);
    const settle = useCallback((ok) => {
        current.current?.resolve(ok);
        current.current = null;
        setOpen(false);
    }, []);
    const danger = pending?.danger ?? true;
    return (_jsxs(ConfirmContext.Provider, { value: confirm, children: [children, _jsx(Dialog, { open: open, onClose: () => settle(false), title: pending?.title, className: "max-w-md", children: pending && (_jsxs("div", { className: "space-y-5 p-5", children: [_jsxs("div", { className: "flex gap-3", children: [danger && (_jsx("span", { className: "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600", children: _jsx(AlertTriangle, { className: "h-4 w-4", "aria-hidden": true }) })), _jsx("div", { className: "pt-1.5 text-sm text-slate-600", children: pending.message })] }), _jsxs("div", { className: "flex justify-end gap-3", children: [_jsx(Button, { variant: "secondary", onClick: () => settle(false), autoFocus: true, children: en.common.cancel }), _jsx(Button, { variant: danger ? 'dangerSolid' : 'primary', onClick: () => settle(true), children: pending.confirmLabel })] })] })) })] }));
}
//# sourceMappingURL=ConfirmDialog.js.map