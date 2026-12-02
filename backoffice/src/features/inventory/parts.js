import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useItemSearch } from './api.js';
const t = en.inventory.common;
const SYNC_TONES = { PENDING: 'amber', SENT: 'green', FAILED: 'red' };
export function SyncBadge({ status, error }) {
    return (_jsx("span", { title: status === 'FAILED' && error ? error : t.syncHint[status], className: "inline-flex whitespace-nowrap", children: _jsx(Badge, { tone: SYNC_TONES[status], children: t.sync[status] }) }));
}
export function IconAction({ label, onClick, disabled, children }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40", children: children }));
}
export function Pager({ page, pageSize, total, onPage }) {
    if (total === 0)
        return null;
    const from = (page - 1) * pageSize + 1;
    const to = Math.min(page * pageSize, total);
    return (_jsxs("div", { className: "flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: t.page(from, to, total) }), _jsxs("span", { className: "flex gap-1.5", children: [_jsx(IconAction, { label: t.previous, disabled: page === 1, onClick: () => onPage(page - 1), children: _jsx(ChevronLeft, { className: "h-4 w-4" }) }), _jsx(IconAction, { label: t.next, disabled: to >= total, onClick: () => onPage(page + 1), children: _jsx(ChevronRight, { className: "h-4 w-4" }) })] })] }));
}
/**
 * Search box that finds catalogue items (name, code or barcode) and hands the picked one back.
 * Services are left out: they hold no stock.
 */
export function ItemSearchPicker({ onPick, placeholder = t.findItem, className, exclude = [], includeServices = false, }) {
    const [text, setText] = useState('');
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const query = useDebouncedValue(text.trim(), 250);
    const search = useItemSearch(query);
    const results = (search.data?.data ?? []).filter((item) => (includeServices || item.itemTyCd !== 'SERVICE') && !exclude.includes(item.id));
    const box = useRef(null);
    useEffect(() => setActive(0), [query]);
    useEffect(() => {
        const close = (event) => box.current && !box.current.contains(event.target) && setOpen(false);
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, []);
    const pick = (item) => {
        onPick(item);
        setText('');
        setOpen(false);
    };
    return (_jsxs("div", { ref: box, className: clsx('relative', className), children: [_jsx(Search, { className: "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", "aria-hidden": true }), _jsx("input", { className: "field-input pl-9", role: "combobox", "aria-expanded": open && query.length > 0, "aria-label": placeholder, placeholder: placeholder, value: text, onChange: (event) => {
                    setText(event.target.value);
                    setOpen(true);
                }, onFocus: () => setOpen(true), onKeyDown: (event) => {
                    if (event.key === 'ArrowDown')
                        setActive((value) => Math.min(value + 1, results.length - 1));
                    else if (event.key === 'ArrowUp')
                        setActive((value) => Math.max(value - 1, 0));
                    else if (event.key === 'Enter' && results[active]) {
                        event.preventDefault();
                        pick(results[active]);
                    }
                    else if (event.key === 'Escape')
                        setOpen(false);
                } }), open && query.length > 0 && (_jsxs("ul", { role: "listbox", className: "absolute z-30 mt-1.5 max-h-72 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1 shadow-pop", children: [search.isLoading && _jsx("li", { className: "px-3 py-2 text-sm text-slate-500", children: en.common.loading }), search.isSuccess && results.length === 0 && _jsx("li", { className: "px-3 py-2 text-sm text-slate-500", children: t.noItemMatches }), results.map((item, index) => (_jsx("li", { role: "option", "aria-selected": index === active, children: _jsxs("button", { type: "button", onMouseEnter: () => setActive(index), onClick: () => pick(item), className: clsx('flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm', index === active ? 'bg-brand-50' : 'hover:bg-slate-50'), children: [_jsxs("span", { className: "min-w-0", children: [_jsx("span", { className: "block truncate font-medium text-slate-900", children: item.name }), _jsxs("span", { className: "block truncate font-mono text-xs text-slate-500", children: [item.itemCd, item.barcode ? ` · ${item.barcode}` : ''] })] }), _jsx("span", { className: "shrink-0 text-xs text-slate-500", children: item.qtyUnitCd })] }) }, item.id)))] }))] }));
}
//# sourceMappingURL=parts.js.map