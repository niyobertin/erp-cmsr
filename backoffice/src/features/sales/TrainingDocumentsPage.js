import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { FileText, MonitorSmartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useTrainingInvoices } from './api.js';
const t = en.sales.training;
const PAGE_SIZE = 25;
const statusLabel = en.sales.statuses;
const tones = {
    APPROVED: 'green',
    PENDING_SIGNATURE: 'amber',
    FAILED: 'red',
    DRAFT: 'slate',
    CANCELLED: 'slate',
    REFUNDED: 'blue',
};
const when = (iso) => iso
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Kigali',
        dateStyle: 'medium',
        timeStyle: 'short',
    }).format(new Date(iso))
    : '—';
const money = (value) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function TrainingDocumentsPage() {
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const q = useDebouncedValue(search.trim(), 300);
    useEffect(() => setPage(1), [q, status]);
    const invoices = useTrainingInvoices({
        q: q || undefined,
        status: status || undefined,
        page,
        pageSize: PAGE_SIZE,
    });
    const total = invoices.data?.total ?? 0;
    const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const last = Math.min(page * PAGE_SIZE, total);
    return (_jsx(Can, { permission: [PERMISSIONS.SALES_TRAINING, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(FileText, { className: "h-8 w-8" }), title: t.documentsTitle, description: t.documentsIntro, actions: _jsx(Can, { permission: [PERMISSIONS.SALES_TRAINING], children: _jsxs(Link, { to: "/sales/training", className: "inline-flex h-10 items-center gap-2 rounded-lg bg-orange-500 px-4 text-sm font-semibold text-white hover:bg-orange-600", children: [_jsx(MonitorSmartphone, { className: "h-4 w-4", "aria-hidden": true }), t.openTill] }) }) }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap gap-3 border-b border-slate-100 p-4", children: [_jsx("input", { className: "field-input min-w-[240px] flex-1", placeholder: en.sales.search, "aria-label": en.sales.search, value: search, onChange: (event) => setSearch(event.target.value) }), _jsx(SearchSelect, { className: "w-48", "aria-label": en.sales.columns.status, value: status, onChange: setStatus, options: [
                                        { value: '', label: en.sales.allStatuses },
                                        ...Object.entries(statusLabel).map(([value, label]) => ({ value, label })),
                                    ] })] }), _jsxs("div", { className: "overflow-x-auto p-2", children: [invoices.isLoading && _jsx(LoadingState, {}), invoices.isError && (_jsx(ErrorState, { message: invoices.error.message, onRetry: () => void invoices.refetch() })), invoices.data?.data.length === 0 && _jsx(EmptyState, { message: t.empty }), invoices.data && invoices.data.data.length > 0 && (_jsxs("table", { className: clsx('w-full min-w-[780px] text-left text-sm', invoices.isPlaceholderData && 'opacity-60'), children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: en.sales.columns.invoice }), _jsx("th", { className: "px-4 py-3", children: en.sales.columns.date }), _jsx("th", { className: "px-4 py-3", children: en.sales.columns.customer }), _jsx("th", { className: "px-4 py-3 text-right", children: en.sales.columns.total }), _jsx("th", { className: "px-4 py-3", children: en.sales.issuedBy }), _jsx("th", { className: "rounded-r-lg px-4 py-3", children: en.sales.columns.status })] }) }), _jsx("tbody", { children: invoices.data.data.map((row) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsxs("td", { className: "px-4 py-3 font-mono text-xs font-semibold text-orange-800", children: [row.label, " ", row.invcNo] }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-slate-600", children: when(row.confirmedAt ?? row.createdAt) }), _jsx("td", { className: "px-4 py-3", children: row.custName ?? en.sales.walkIn }), _jsx("td", { className: "px-4 py-3 text-right font-mono", children: money(row.totals.totAmt) }), _jsx("td", { className: "px-4 py-3 text-slate-600", children: row.issuedBy }), _jsx("td", { className: "px-4 py-3", children: _jsx(Badge, { tone: tones[row.status], children: statusLabel[row.status] }) })] }, row.id))) })] }))] }), total > 0 && (_jsxs("div", { className: "flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: en.sales.page(first, last, total) }), _jsxs("span", { className: "flex gap-2", children: [_jsx("button", { type: "button", disabled: page === 1, onClick: () => setPage((value) => value - 1), className: "rounded border border-slate-200 px-3 py-1 disabled:opacity-40", children: en.sales.previous }), _jsx("button", { type: "button", disabled: last >= total, onClick: () => setPage((value) => value + 1), className: "rounded border border-slate-200 px-3 py-1 disabled:opacity-40", children: en.sales.next })] })] }))] })] }) }));
}
//# sourceMappingURL=TrainingDocumentsPage.js.map