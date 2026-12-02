import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { ListOrdered, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, OUTBOX_STATUSES, PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useOutbox, useRetryOutbox } from './api.js';
const t = en.rra.queue;
const PAGE_SIZE = 25;
const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');
/** Settings > RRA sync queue (CMSR-31): the ordered outbox by status, with Retry for managers. */
export function SyncQueuePage() {
    const [status, setStatus] = useState('PENDING');
    const [page, setPage] = useState(1);
    const queue = useOutbox(status, page, PAGE_SIZE);
    const canRetry = usePermission(PERMISSIONS.SETTINGS_MANAGE);
    const pages = queue.data ? Math.max(1, Math.ceil(queue.data.total / PAGE_SIZE)) : 1;
    return (_jsx(Can, { permission: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(ListOrdered, { className: "h-8 w-8" }), title: t.title, description: t.intro }), _jsxs(Card, { className: "overflow-hidden", children: [_jsx("div", { role: "tablist", "aria-label": t.title, className: "flex gap-1 border-b border-slate-100 px-4 pt-3", children: OUTBOX_STATUSES.map((tab) => {
                                const count = queue.data?.counts[tab];
                                return (_jsxs("button", { type: "button", role: "tab", "aria-selected": tab === status, onClick: () => {
                                        setStatus(tab);
                                        setPage(1);
                                    }, className: clsx('-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition', tab === status ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'), children: [t.tabs[tab], count !== undefined && (_jsx("span", { className: clsx('rounded-full px-2 py-0.5 text-xs font-semibold', tab === 'DEAD' && count > 0 ? 'bg-red-100 text-red-700' : tab === 'FAILED' && count > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'), children: count }))] }, tab));
                            }) }), status === 'DEAD' && _jsx("p", { className: "border-b border-slate-100 bg-red-50/60 px-6 py-3 text-sm text-red-700", children: t.deadHint }), _jsxs("div", { className: "p-2", role: "tabpanel", children: [queue.isLoading && _jsx(LoadingState, {}), queue.isError && _jsx(ErrorState, { onRetry: () => void queue.refetch() }), queue.data?.data.length === 0 && _jsx(EmptyState, { message: t.empty[status] }), queue.data && queue.data.data.length > 0 && (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-3 py-3", children: t.columns.id }), _jsx("th", { className: "px-3 py-3", children: t.columns.endpoint }), _jsx("th", { className: "px-3 py-3", children: t.columns.source }), _jsx("th", { className: "px-3 py-3 text-right", children: t.columns.attempts }), _jsx("th", { className: "px-3 py-3", children: status === 'SENT' ? t.columns.sent : status === 'PENDING' ? t.columns.created : t.columns.next }), _jsx("th", { className: "px-3 py-3", children: t.columns.error }), _jsx("th", { className: "rounded-r-lg px-3 py-3" })] }) }), _jsx("tbody", { children: queue.data.data.map((row) => (_jsx(QueueRow, { row: row, canRetry: canRetry }, row.id))) })] }) }))] }), queue.data && pages > 1 && (_jsxs("div", { className: "flex items-center justify-between border-t border-slate-100 px-6 py-3 text-sm text-slate-600", children: [_jsx("span", { children: t.page(page, pages) }), _jsxs("div", { className: "flex gap-2", children: [_jsx(Button, { variant: "secondary", size: "sm", disabled: page <= 1, onClick: () => setPage((value) => value - 1), children: t.previous }), _jsx(Button, { variant: "secondary", size: "sm", disabled: page >= pages, onClick: () => setPage((value) => value + 1), children: t.next })] })] }))] })] }) }));
}
function QueueRow({ row, canRetry }) {
    const retry = useRetryOutbox();
    const toast = useToast();
    const run = async () => {
        try {
            await retry.mutateAsync(row.id);
            toast.success(t.retried(row.id));
        }
        catch (caught) {
            toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    };
    return (_jsxs("tr", { className: "border-b border-slate-100 align-top last:border-0", children: [_jsx("td", { className: "px-3 py-3 font-mono text-xs text-slate-500", children: row.id }), _jsxs("td", { className: "px-3 py-3", children: [_jsx("span", { className: "font-mono text-xs text-slate-900", children: row.endpoint }), row.dependsOn && _jsx("span", { className: "block text-xs text-slate-500", children: t.dependsOn(row.dependsOn) })] }), _jsxs("td", { className: "px-3 py-3 text-slate-700", children: [row.sourceType, _jsx("span", { className: "block max-w-[180px] truncate font-mono text-xs text-slate-400", title: row.sourceId, children: row.sourceId })] }), _jsx("td", { className: "px-3 py-3 text-right tabular-nums", children: row.attempts }), _jsx("td", { className: "whitespace-nowrap px-3 py-3 text-slate-600", children: row.status === 'SENT' ? when(row.sentAt) : row.status === 'PENDING' ? when(row.createdAt) : when(row.nextTryAt) }), _jsx("td", { className: "max-w-[320px] px-3 py-3 text-slate-600", children: row.lastError ? (_jsxs("span", { children: [row.lastResultCd && _jsxs("span", { className: "mr-1 font-mono text-xs text-slate-400", children: ["[", row.lastResultCd, "]"] }), row.lastError] })) : ('—') }), _jsx("td", { className: "px-3 py-3 text-right", children: canRetry && (row.status === 'FAILED' || row.status === 'DEAD') && (_jsx(Button, { variant: "secondary", size: "sm", icon: _jsx(RotateCcw, { className: "h-3.5 w-3.5", "aria-hidden": true }), disabled: retry.isPending, onClick: () => void run(), children: t.retry })) })] }));
}
//# sourceMappingURL=SyncQueuePage.js.map