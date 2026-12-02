import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ChevronDown, Plus, User, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { CustomerFormDialog } from '../customers/CustomerFormDialog.js';
/**
 * Customer dropdown of the till (CMSR-49): search by name, TIN, mobile or customer no.; "Walk-in" clears
 * the customer. When nobody matches, "New customer" opens the customer drawer (with the RRA TIN check)
 * and the saved customer is selected at once. F4 opens it.
 */
export const CustomerPicker = forwardRef(function CustomerPicker({ value, onChange }, ref) {
    const [open, setOpen] = useState(false);
    const [text, setText] = useState('');
    const [active, setActive] = useState(0);
    const [creating, setCreating] = useState(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const box = useRef(null);
    const input = useRef(null);
    const q = useDebouncedValue(text.trim(), 200);
    const results = useQuery({
        queryKey: ['pos', 'customers', q],
        queryFn: () => api.get(`/api/v1/customers?active=true&pageSize=8${q ? `&q=${encodeURIComponent(q)}` : ''}`),
        enabled: open,
    });
    const rows = results.data?.data ?? [];
    useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);
    useEffect(() => {
        if (open)
            setTimeout(() => input.current?.focus(), 0);
        else
            setText('');
    }, [open]);
    useEffect(() => setActive(0), [q]);
    useEffect(() => {
        const close = (event) => box.current && !box.current.contains(event.target) && setOpen(false);
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, []);
    const pick = (customer) => {
        onChange(customer);
        setOpen(false);
    };
    const create = () => {
        setOpen(false);
        setCreating({ seq: (creating?.seq ?? 0) + 1 });
        setDrawerOpen(true);
    };
    return (_jsxs("div", { ref: box, className: "relative", children: [_jsxs("div", { className: clsx('flex h-12 items-center gap-3 rounded-xl border bg-white px-4', open ? 'border-brand-500 ring-4 ring-brand-100' : 'border-slate-300 hover:border-brand-300'), children: [_jsx(User, { className: "h-5 w-5 shrink-0 text-slate-500", "aria-hidden": true }), open ? (_jsx("input", { ref: input, role: "combobox", "aria-expanded": true, "aria-label": "Find customer", placeholder: "Name, TIN, mobile or customer no.", value: text, onChange: (event) => setText(event.target.value), onKeyDown: (event) => {
                            if (event.key === 'ArrowDown')
                                setActive((index) => Math.min(index + 1, rows.length - 1));
                            else if (event.key === 'ArrowUp')
                                setActive((index) => Math.max(index - 1, 0));
                            else if (event.key === 'Enter') {
                                event.preventDefault();
                                if (rows[active])
                                    pick(rows[active]);
                                else if (q)
                                    create();
                            }
                            else if (event.key === 'Escape') {
                                event.stopPropagation();
                                setOpen(false);
                            }
                        }, className: "h-full min-w-0 flex-1 bg-transparent font-medium outline-none" })) : (_jsx("button", { type: "button", onClick: () => setOpen(true), className: "h-full min-w-0 flex-1 truncate text-left font-medium", "data-testid": "customer-button", children: value ? `${value.name}${value.tin ? ` · TIN ${value.tin}` : ''}` : 'Walk-in customer · F4' })), value && !open ? (_jsx("button", { type: "button", "aria-label": "Remove customer (walk-in)", onClick: () => onChange(null), className: "rounded-md p-1 text-slate-500 hover:bg-slate-100", children: _jsx(X, { className: "h-4 w-4" }) })) : (_jsx(ChevronDown, { className: "h-4 w-4 text-slate-500", "aria-hidden": true }))] }), open && (_jsxs("div", { role: "listbox", "aria-label": "Customers", className: "absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop", children: [_jsx("button", { type: "button", role: "option", "aria-selected": false, onClick: () => pick(null), className: "flex w-full items-center gap-2 border-b border-slate-100 px-4 py-2.5 text-left text-sm text-slate-600 hover:bg-slate-50", children: "Walk-in customer (no customer)" }), _jsxs("div", { className: "max-h-72 overflow-y-auto", children: [results.isLoading && _jsx("p", { className: "px-4 py-3 text-sm text-slate-500", children: "Searching\u2026" }), results.isSuccess && rows.length === 0 && _jsxs("p", { className: "px-4 py-3 text-sm text-slate-500", children: ["No customer found", q ? ` for “${q}”` : '', "."] }), rows.map((customer, index) => (_jsxs("button", { type: "button", role: "option", "aria-selected": index === active, onMouseEnter: () => setActive(index), onClick: () => pick(customer), className: clsx('block w-full px-4 py-2.5 text-left', index === active ? 'bg-brand-50' : 'hover:bg-slate-50'), children: [_jsxs("span", { className: "flex items-center gap-2 font-medium text-slate-900", children: [customer.name, customer.isBusiness && _jsx("span", { className: "rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-semibold text-brand-700", children: "Business" }), customer.priceGroup && _jsxs("span", { className: "rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600", children: ["Group ", customer.priceGroup] })] }), _jsx("span", { className: "block text-xs text-slate-500", children: [customer.tin && `TIN ${customer.tin}`, customer.mobile, `No. ${customer.custNo}`].filter(Boolean).join(' · ') })] }, customer.id)))] }), _jsxs("button", { type: "button", onClick: create, className: "flex w-full items-center gap-2 border-t border-slate-100 px-4 py-3 text-left font-semibold text-brand-700 hover:bg-brand-50", children: [_jsx(Plus, { className: "h-4 w-4", "aria-hidden": true }), " New customer"] })] })), creating && (_jsx(CustomerFormDialog, { open: drawerOpen, customer: null, onClose: () => setDrawerOpen(false), onSaved: (saved) => {
                    setDrawerOpen(false);
                    onChange(saved);
                } }, creating.seq))] }));
});
//# sourceMappingURL=CustomerPicker.js.map