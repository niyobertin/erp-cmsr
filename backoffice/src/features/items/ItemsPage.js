import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Eye, Info, Package, Pencil, Plus, Power, PowerOff, RefreshCw, Search, } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ITEM_READ_PERMISSIONS, PERMISSIONS, PRODUCT_TYPES, } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useItems, useResyncFailedItems, useResyncItem, useSetItemActive } from './api.js';
import { CategorySelect } from '../categories/CategorySelect.js';
import { ItemDetailsDialog } from './ItemDetailsDialog.js';
import { ItemFormDialog } from './ItemFormDialog.js';
import { formatAmount } from './format.js';
const t = en.items;
const PAGE_SIZE = 25;
const SYNC_TONES = {
    PENDING: 'amber',
    SENT: 'green',
    FAILED: 'red',
};
/** Catalogue > Items (CMSR-34): search, filters and the item form. */
export function ItemsPage() {
    const canManage = usePermission(PERMISSIONS.ITEMS_MANAGE);
    const [search, setSearch] = useState('');
    const [type, setType] = useState('');
    const [status, setStatus] = useState('');
    const [categoryId, setCategoryId] = useState('');
    const [page, setPage] = useState(1);
    const [dialog, setDialog] = useState(null);
    const [dialogOpen, setDialogOpen] = useState(false);
    const debouncedSearch = useDebouncedValue(search.trim(), 300);
    const toast = useToast();
    const confirm = useConfirm();
    const setActive = useSetItemActive();
    const resync = useResyncItem();
    const resyncFailed = useResyncFailedItems();
    useEffect(() => setPage(1), [debouncedSearch, type, status, categoryId]);
    const items = useItems({
        page,
        pageSize: PAGE_SIZE,
        q: debouncedSearch || undefined,
        type: type || undefined,
        categoryId: categoryId || undefined,
        active: status === '' ? undefined : status === 'active',
    });
    const filtered = Boolean(debouncedSearch || type || status || categoryId);
    const total = items.data?.total ?? 0;
    const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const to = Math.min(page * PAGE_SIZE, total);
    const openForm = (item) => {
        setDialog({ kind: 'form', item, seq: (dialog?.seq ?? 0) + 1 });
        setDialogOpen(true);
    };
    const openDetails = (item) => {
        setDialog({ kind: 'details', item, seq: (dialog?.seq ?? 0) + 1 });
        setDialogOpen(true);
    };
    const toggleActive = async (item) => {
        if (item.active) {
            const ok = await confirm({
                title: t.deactivateConfirm.title,
                message: t.deactivateConfirm.text(item.name),
                confirmLabel: t.deactivateConfirm.button,
            });
            if (!ok)
                return;
        }
        try {
            const saved = await setActive.mutateAsync({ id: item.id, active: !item.active });
            toast.success(saved.active ? t.activated(saved.itemCd) : t.deactivated(saved.itemCd));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    const sendAgain = async (item) => {
        const ok = await confirm({
            title: t.resyncConfirm.title,
            message: t.resyncConfirm.text(item.name, item.itemCd),
            confirmLabel: t.resyncConfirm.button,
            danger: false,
        });
        if (!ok)
            return;
        try {
            const saved = await resync.mutateAsync(item.id);
            toast.success(t.resynced(saved.itemCd));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    const sendFailedAgain = async () => {
        const ok = await confirm({
            title: t.resyncFailedConfirm.title,
            message: t.resyncFailedConfirm.text,
            confirmLabel: t.resyncFailedConfirm.button,
            danger: false,
        });
        if (!ok)
            return;
        try {
            const result = await resyncFailed.mutateAsync();
            toast.success(t.resyncedFailed(result.queued, result.skipped));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    return (_jsx(Can, { permission: ITEM_READ_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Package, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: canManage && (_jsxs("div", { className: "flex flex-wrap gap-2", children: [_jsx(Button, { size: "lg", variant: "secondary", icon: _jsx(RefreshCw, { className: clsx('h-5 w-5', resyncFailed.isPending && 'animate-spin') }), disabled: resyncFailed.isPending, onClick: () => void sendFailedAgain(), children: t.resyncFailed }), _jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: () => openForm(null), children: t.newItem })] })) }), !canManage && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center gap-3 border-b border-slate-100 p-4", children: [_jsxs("label", { className: "relative min-w-[240px] flex-1", children: [_jsx("span", { className: "sr-only", children: t.search }), _jsx(Search, { className: "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", "aria-hidden": true }), _jsx("input", { className: "field-input pl-9", placeholder: t.search, value: search, onChange: (event) => setSearch(event.target.value) })] }), _jsx(SearchSelect, { className: "w-48", "aria-label": t.columns.type, value: type, onChange: (next) => setType(next), options: [
                                        { value: '', label: t.allTypes },
                                        ...PRODUCT_TYPES.map((value) => ({ value, label: t.types[value] })),
                                    ] }), _jsx(CategorySelect, { className: "w-56", value: categoryId, onChange: setCategoryId, emptyLabel: en.categories.all }), _jsx(SearchSelect, { className: "w-40", "aria-label": t.columns.status, value: status, onChange: (next) => setStatus(next), options: [
                                        { value: '', label: t.allStatuses },
                                        { value: 'active', label: t.statuses.active },
                                        { value: 'inactive', label: t.statuses.inactive },
                                    ] })] }), _jsxs("div", { className: "p-2", children: [items.isLoading && _jsx(LoadingState, {}), items.isError && (_jsx(ErrorState, { message: items.error.message, onRetry: () => void items.refetch() })), items.data?.data.length === 0 && (_jsx(EmptyState, { message: filtered ? t.emptyFiltered : t.empty })), items.data && items.data.data.length > 0 && (_jsx("div", { className: clsx('overflow-x-auto transition-opacity', items.isPlaceholderData && 'opacity-60'), children: _jsxs("table", { className: "w-full min-w-[920px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: t.columns.itemCd }), _jsx("th", { className: "px-4 py-3", children: t.columns.name }), _jsx("th", { className: "px-4 py-3", children: t.columns.type }), _jsx("th", { className: "px-4 py-3 text-center", children: t.columns.tax }), _jsx("th", { className: "px-4 py-3 text-right", children: t.columns.price }), _jsx("th", { className: "px-4 py-3", children: t.columns.rra }), _jsx("th", { className: "px-4 py-3", children: t.columns.status }), _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: t.columns.actions })] }) }), _jsx("tbody", { children: items.data.data.map((item) => (_jsxs("tr", { className: clsx('border-b border-slate-100 last:border-0', !item.active && 'text-slate-400'), children: [_jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700", children: item.itemCd }), _jsxs("td", { className: "max-w-[280px] px-4 py-3", children: [_jsx("button", { type: "button", onClick: () => openDetails(item), className: clsx('block max-w-full truncate text-left font-medium hover:text-brand-600 hover:underline', item.active ? 'text-slate-900' : 'text-slate-500'), children: item.name }), item.barcode && (_jsx("span", { className: "block truncate font-mono text-xs text-slate-500", children: item.barcode }))] }), _jsx("td", { className: "px-4 py-3", children: t.types[item.itemTyCd] }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx(Badge, { tone: "slate", children: item.taxTyCd }) }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-right font-mono", children: formatAmount(item.defaultPrice) }), _jsx("td", { className: "px-4 py-3", children: _jsx("span", { title: item.syncStatus === 'FAILED' && item.syncError
                                                                    ? t.syncFailedHint(item.syncError)
                                                                    : t.syncHint[item.syncStatus], className: "inline-flex whitespace-nowrap", children: _jsx(Badge, { tone: SYNC_TONES[item.syncStatus], children: t.sync[item.syncStatus] }) }) }), _jsx("td", { className: "px-4 py-3", children: _jsx(Badge, { tone: item.active ? 'green' : 'slate', children: item.active ? t.statuses.active : t.statuses.inactive }) }), _jsx("td", { className: "px-4 py-3", children: _jsxs("span", { className: "flex justify-center gap-1.5", children: [_jsx(RowAction, { label: `${t.actions.view}: ${item.itemCd}`, onClick: () => openDetails(item), children: _jsx(Eye, { className: "h-4 w-4" }) }), canManage && (_jsxs(_Fragment, { children: [_jsx(RowAction, { label: `${t.actions.edit}: ${item.itemCd}`, onClick: () => openForm(item), children: _jsx(Pencil, { className: "h-4 w-4" }) }), _jsx(RowAction, { label: `${item.active ? t.actions.deactivate : t.actions.activate}: ${item.itemCd}`, disabled: setActive.isPending, onClick: () => void toggleActive(item), children: item.active ? (_jsx(PowerOff, { className: "h-4 w-4" })) : (_jsx(Power, { className: "h-4 w-4" })) }), item.syncStatus !== 'SENT' && (_jsx(RowAction, { label: `${t.actions.resync}: ${item.itemCd}`, disabled: resync.isPending, onClick: () => void sendAgain(item), children: _jsx(RefreshCw, { className: "h-4 w-4" }) }))] }))] }) })] }, item.id))) })] }) }))] }), total > 0 && (_jsxs("div", { className: "flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: t.page(from, to, total) }), _jsxs("span", { className: "flex gap-1.5", children: [_jsx(RowAction, { label: t.previous, disabled: page === 1, onClick: () => setPage((value) => value - 1), children: _jsx(ChevronLeft, { className: "h-4 w-4" }) }), _jsx(RowAction, { label: t.next, disabled: to >= total, onClick: () => setPage((value) => value + 1), children: _jsx(ChevronRight, { className: "h-4 w-4" }) })] })] }))] }), _jsxs("p", { className: "flex items-center gap-2 text-xs text-slate-500", children: [_jsx(Info, { className: "h-3.5 w-3.5", "aria-hidden": true }), " ", t.rraNote] }), dialog?.kind === 'details' && (_jsx(ItemDetailsDialog, { open: dialogOpen, item: dialog.item, canManage: canManage, onClose: () => setDialogOpen(false), onEdit: () => openForm(dialog.item) }, dialog.seq)), dialog?.kind === 'form' && (_jsx(ItemFormDialog, { open: dialogOpen, item: dialog.item, onClose: () => setDialogOpen(false), onSaved: (saved, created) => {
                        toast.success(created ? t.created(saved.itemCd) : t.saved(saved.itemCd));
                        setDialogOpen(false);
                    } }, dialog.seq))] }) }));
}
function RowAction({ label, onClick, disabled, children, }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40", children: children }));
}
//# sourceMappingURL=ItemsPage.js.map