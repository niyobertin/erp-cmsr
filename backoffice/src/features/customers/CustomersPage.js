import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Info, Pencil, Plus, Power, PowerOff, Search, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CUSTOMER_ACTIVE_PERMISSIONS, CUSTOMER_READ_PERMISSIONS, CUSTOMER_WRITE_PERMISSIONS, } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { CustomerFormDialog } from './CustomerFormDialog.js';
import { useCustomers, useSetCustomerActive } from './api.js';
const t = en.customers;
const PAGE_SIZE = 25;
const SYNC_TONES = {
    PENDING: 'amber',
    SENT: 'green',
    FAILED: 'red',
    NONE: 'slate',
};
/** Customers (CMSR-38): search, business filter, RRA backup badge and the customer form. */
export function CustomersPage() {
    const canWrite = usePermission(CUSTOMER_WRITE_PERMISSIONS);
    const canToggle = usePermission(CUSTOMER_ACTIVE_PERMISSIONS);
    const [search, setSearch] = useState('');
    const [kind, setKind] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const [form, setForm] = useState(null);
    const [formOpen, setFormOpen] = useState(false);
    const debouncedSearch = useDebouncedValue(search.trim(), 300);
    const toast = useToast();
    const confirm = useConfirm();
    const setActive = useSetCustomerActive();
    useEffect(() => setPage(1), [debouncedSearch, kind, status]);
    const customers = useCustomers({
        page,
        pageSize: PAGE_SIZE,
        q: debouncedSearch || undefined,
        isBusiness: kind === '' ? undefined : kind === 'business',
        active: status === '' ? undefined : status === 'active',
    });
    const filtered = Boolean(debouncedSearch || kind || status);
    const total = customers.data?.total ?? 0;
    const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const to = Math.min(page * PAGE_SIZE, total);
    const openForm = (customer) => {
        setForm({ customer, seq: (form?.seq ?? 0) + 1 });
        setFormOpen(true);
    };
    const toggleActive = async (customer) => {
        if (customer.active) {
            const ok = await confirm({ title: t.deactivateConfirm.title, message: t.deactivateConfirm.text(customer.name), confirmLabel: t.deactivateConfirm.button });
            if (!ok)
                return;
        }
        try {
            const saved = await setActive.mutateAsync({ id: customer.id, active: !customer.active });
            toast.success(saved.active ? t.activated(saved.custNo) : t.deactivated(saved.custNo));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    return (_jsx(Can, { permission: CUSTOMER_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Users, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: canWrite && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: () => openForm(null), children: t.newCustomer })) }), !canWrite && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center gap-3 border-b border-slate-100 p-4", children: [_jsxs("label", { className: "relative min-w-[240px] flex-1", children: [_jsx("span", { className: "sr-only", children: t.search }), _jsx(Search, { className: "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", "aria-hidden": true }), _jsx("input", { className: "field-input pl-9", placeholder: t.search, value: search, onChange: (event) => setSearch(event.target.value) })] }), _jsx(SearchSelect, { className: "w-44", "aria-label": t.columns.kind, value: kind, onChange: (next) => setKind(next), options: [
                                        { value: '', label: t.allKinds },
                                        { value: 'business', label: t.kinds.business },
                                        { value: 'person', label: t.kinds.person },
                                    ] }), _jsx(SearchSelect, { className: "w-40", "aria-label": t.columns.status, value: status, onChange: (next) => setStatus(next), options: [
                                        { value: '', label: t.allStatuses },
                                        { value: 'active', label: en.common.active },
                                        { value: 'inactive', label: en.common.inactive },
                                    ] })] }), _jsxs("div", { className: "p-2", children: [customers.isLoading && _jsx(LoadingState, {}), customers.isError && _jsx(ErrorState, { message: customers.error.message, onRetry: () => void customers.refetch() }), customers.data?.data.length === 0 && _jsx(EmptyState, { message: filtered ? t.emptyFiltered : t.empty }), customers.data && customers.data.data.length > 0 && (_jsx("div", { className: clsx('overflow-x-auto transition-opacity', customers.isPlaceholderData && 'opacity-60'), children: _jsxs("table", { className: "w-full min-w-[900px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: t.columns.custNo }), _jsx("th", { className: "px-4 py-3", children: t.columns.name }), _jsx("th", { className: "px-4 py-3", children: t.columns.tin }), _jsx("th", { className: "px-4 py-3", children: t.columns.mobile }), _jsx("th", { className: "px-4 py-3", children: t.columns.kind }), _jsx("th", { className: "px-4 py-3 text-center", children: t.columns.priceGroup }), _jsx("th", { className: "px-4 py-3", children: t.columns.rra }), _jsx("th", { className: "px-4 py-3", children: t.columns.status }), (canWrite || canToggle) && _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: t.columns.actions })] }) }), _jsx("tbody", { children: customers.data.data.map((customer) => {
                                                    const sync = customer.syncStatus ?? 'NONE';
                                                    return (_jsxs("tr", { className: clsx('border-b border-slate-100 last:border-0', !customer.active && 'text-slate-400'), children: [_jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700", children: customer.custNo }), _jsxs("td", { className: "max-w-[260px] px-4 py-3", children: [_jsx("span", { className: clsx('block truncate font-medium', customer.active ? 'text-slate-900' : 'text-slate-500'), children: customer.name }), customer.email && _jsx("span", { className: "block truncate text-xs text-slate-500", children: customer.email })] }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono", children: customer.tin ?? '—' }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono", children: customer.mobile ?? '—' }), _jsx("td", { className: "px-4 py-3", children: _jsx(Badge, { tone: customer.isBusiness ? 'blue' : 'slate', children: customer.isBusiness ? t.kinds.business : t.kinds.person }) }), _jsx("td", { className: "px-4 py-3 text-center", children: customer.priceGroup ?? '—' }), _jsx("td", { className: "px-4 py-3", children: _jsx("span", { className: "inline-flex whitespace-nowrap", title: customer.syncStatus === 'FAILED' && customer.syncError ? t.syncFailedHint(customer.syncError) : t.syncHint[sync], children: _jsx(Badge, { tone: SYNC_TONES[sync], children: t.sync[sync] }) }) }), _jsx("td", { className: "px-4 py-3", children: _jsx(Badge, { tone: customer.active ? 'green' : 'slate', children: customer.active ? en.common.active : en.common.inactive }) }), (canWrite || canToggle) && (_jsx("td", { className: "px-4 py-3", children: _jsxs("span", { className: "flex justify-center gap-1.5", children: [canWrite && (_jsx(RowAction, { label: `${t.actions.edit}: ${customer.custNo}`, onClick: () => openForm(customer), children: _jsx(Pencil, { className: "h-4 w-4" }) })), canToggle && (_jsx(RowAction, { label: `${customer.active ? t.actions.deactivate : t.actions.activate}: ${customer.custNo}`, disabled: setActive.isPending, onClick: () => void toggleActive(customer), children: customer.active ? _jsx(PowerOff, { className: "h-4 w-4" }) : _jsx(Power, { className: "h-4 w-4" }) }))] }) }))] }, customer.id));
                                                }) })] }) }))] }), total > 0 && (_jsxs("div", { className: "flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: t.page(from, to, total) }), _jsxs("span", { className: "flex gap-1.5", children: [_jsx(RowAction, { label: t.previous, disabled: page === 1, onClick: () => setPage((value) => value - 1), children: _jsx(ChevronLeft, { className: "h-4 w-4" }) }), _jsx(RowAction, { label: t.next, disabled: to >= total, onClick: () => setPage((value) => value + 1), children: _jsx(ChevronRight, { className: "h-4 w-4" }) })] })] }))] }), _jsxs("p", { className: "flex items-center gap-2 text-xs text-slate-500", children: [_jsx(Info, { className: "h-3.5 w-3.5", "aria-hidden": true }), " ", t.rraNote] }), form && (_jsx(CustomerFormDialog, { open: formOpen, customer: form.customer, onClose: () => setFormOpen(false), onSaved: (saved, created) => {
                        toast.success(created ? t.created(saved.custNo) : t.saved(saved.custNo));
                        setFormOpen(false);
                    } }, form.seq))] }) }));
}
function RowAction({ label, onClick, disabled, children }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40", children: children }));
}
//# sourceMappingURL=CustomersPage.js.map