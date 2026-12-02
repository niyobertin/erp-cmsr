import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Eye, Handshake, Plus, Power, PowerOff, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SUPPLIER_READ_PERMISSIONS, SUPPLIER_WRITE_PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { SupplierDrawer } from './SupplierDrawer.js';
import { useSetSupplierActive, useSuppliers } from './api.js';
const t = en.suppliers;
const PAGE_SIZE = 25;
/** Purchases > Suppliers (CMSR-41): list, search and the supplier drawer (details, item mappings). */
export function SuppliersPage() {
    const canWrite = usePermission(SUPPLIER_WRITE_PERMISSIONS);
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const [drawer, setDrawer] = useState(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const debouncedSearch = useDebouncedValue(search.trim(), 300);
    const toast = useToast();
    const confirm = useConfirm();
    const setActive = useSetSupplierActive();
    useEffect(() => setPage(1), [debouncedSearch, status]);
    const suppliers = useSuppliers({
        page,
        pageSize: PAGE_SIZE,
        q: debouncedSearch || undefined,
        active: status === '' ? undefined : status === 'active',
    });
    const filtered = Boolean(debouncedSearch || status);
    const total = suppliers.data?.total ?? 0;
    const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const to = Math.min(page * PAGE_SIZE, total);
    const open = (supplier) => {
        setDrawer({ supplier, seq: (drawer?.seq ?? 0) + 1 });
        setDrawerOpen(true);
    };
    const toggleActive = async (supplier) => {
        if (supplier.active) {
            const ok = await confirm({ title: t.deactivateConfirm.title, message: t.deactivateConfirm.text(supplier.name), confirmLabel: t.deactivateConfirm.button });
            if (!ok)
                return;
        }
        try {
            const saved = await setActive.mutateAsync({ id: supplier.id, active: !supplier.active });
            toast.success(saved.active ? t.activated(saved.name) : t.deactivated(saved.name));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    return (_jsx(Can, { permission: SUPPLIER_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Handshake, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: canWrite && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: () => open(null), children: t.newSupplier })) }), !canWrite && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center gap-3 border-b border-slate-100 p-4", children: [_jsxs("label", { className: "relative min-w-[240px] flex-1", children: [_jsx("span", { className: "sr-only", children: t.search }), _jsx(Search, { className: "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", "aria-hidden": true }), _jsx("input", { className: "field-input pl-9", placeholder: t.search, value: search, onChange: (event) => setSearch(event.target.value) })] }), _jsx(SearchSelect, { className: "w-40", "aria-label": t.columns.status, value: status, onChange: (next) => setStatus(next), options: [
                                        { value: '', label: t.allStatuses },
                                        { value: 'active', label: en.common.active },
                                        { value: 'inactive', label: en.common.inactive },
                                    ] })] }), _jsxs("div", { className: "p-2", children: [suppliers.isLoading && _jsx(LoadingState, {}), suppliers.isError && _jsx(ErrorState, { message: suppliers.error.message, onRetry: () => void suppliers.refetch() }), suppliers.data?.data.length === 0 && _jsx(EmptyState, { message: filtered ? t.emptyFiltered : t.empty }), suppliers.data && suppliers.data.data.length > 0 && (_jsx("div", { className: clsx('overflow-x-auto transition-opacity', suppliers.isPlaceholderData && 'opacity-60'), children: _jsxs("table", { className: "w-full min-w-[820px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: t.columns.name }), _jsx("th", { className: "px-4 py-3", children: t.columns.tin }), _jsx("th", { className: "px-4 py-3", children: t.columns.phone }), _jsx("th", { className: "px-4 py-3", children: t.columns.terms }), _jsx("th", { className: "px-4 py-3 text-center", children: t.columns.maps }), _jsx("th", { className: "px-4 py-3", children: t.columns.status }), _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: t.columns.actions })] }) }), _jsx("tbody", { children: suppliers.data.data.map((supplier) => (_jsxs("tr", { className: clsx('border-b border-slate-100 last:border-0', !supplier.active && 'text-slate-400'), children: [_jsxs("td", { className: "max-w-[280px] px-4 py-3", children: [_jsx("button", { type: "button", onClick: () => open(supplier), className: clsx('block max-w-full truncate text-left font-medium hover:text-brand-600 hover:underline', supplier.active ? 'text-slate-900' : 'text-slate-500'), children: supplier.name }), supplier.email && _jsx("span", { className: "block truncate text-xs text-slate-500", children: supplier.email })] }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono", children: supplier.tin ?? '—' }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono", children: supplier.phone ?? '—' }), _jsx("td", { className: "whitespace-nowrap px-4 py-3", children: t.days(supplier.paymentTermDays) }), _jsx("td", { className: "px-4 py-3 text-center", children: supplier.itemMapCount }), _jsx("td", { className: "px-4 py-3", children: _jsx(Badge, { tone: supplier.active ? 'green' : 'slate', children: supplier.active ? en.common.active : en.common.inactive }) }), _jsx("td", { className: "px-4 py-3", children: _jsxs("span", { className: "flex justify-center gap-1.5", children: [_jsx(RowAction, { label: `${t.actions.open}: ${supplier.name}`, onClick: () => open(supplier), children: _jsx(Eye, { className: "h-4 w-4" }) }), canWrite && (_jsx(RowAction, { label: `${supplier.active ? t.actions.deactivate : t.actions.activate}: ${supplier.name}`, disabled: setActive.isPending, onClick: () => void toggleActive(supplier), children: supplier.active ? _jsx(PowerOff, { className: "h-4 w-4" }) : _jsx(Power, { className: "h-4 w-4" }) }))] }) })] }, supplier.id))) })] }) }))] }), total > 0 && (_jsxs("div", { className: "flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: t.page(from, to, total) }), _jsxs("span", { className: "flex gap-1.5", children: [_jsx(RowAction, { label: t.previous, disabled: page === 1, onClick: () => setPage((value) => value - 1), children: _jsx(ChevronLeft, { className: "h-4 w-4" }) }), _jsx(RowAction, { label: t.next, disabled: to >= total, onClick: () => setPage((value) => value + 1), children: _jsx(ChevronRight, { className: "h-4 w-4" }) })] })] }))] }), drawer && (_jsx(SupplierDrawer, { open: drawerOpen, supplier: drawer.supplier, canWrite: canWrite, onClose: () => setDrawerOpen(false), onSaved: (saved, created) => toast.success(created ? t.created(saved.name) : t.saved(saved.name)) }, drawer.seq))] }) }));
}
function RowAction({ label, onClick, disabled, children }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40", children: children }));
}
//# sourceMappingURL=SuppliersPage.js.map