import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Database, DownloadCloud, ListTree, RefreshCw, Tags } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, CODE_CLASS_LABELS, PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { ItemClassPicker } from '../../components/rra/ItemClassPicker.js';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { Dialog } from '../../components/ui/Popover.js';
import { useRestoreItemsFromRra } from '../items/api.js';
import { en } from '../../i18n/en.js';
import { useCodeClasses, useRraCodes, useSyncNow, useSyncStates } from './api.js';
const t = en.rra.data;
const kindLabel = (kind) => (kind === 'codes' ? t.codes : t.itemClasses);
/** Settings > RRA data (CMSR-25 / CMSR-26): sync status, "Sync now", and a browser for the lists. */
export function RraDataPage() {
    const states = useSyncStates();
    const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
    return (_jsx(Can, { permission: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Database, { className: "h-8 w-8" }), title: t.title, description: t.intro }), !canManage && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), states.isLoading && _jsx(LoadingState, {}), states.isError && _jsx(ErrorState, { onRetry: () => void states.refetch() }), states.data && (_jsx("div", { className: "grid gap-4 lg:grid-cols-2", children: states.data.map((state) => (_jsx(SyncCard, { state: state, canManage: canManage }, state.kind))) })), canManage && _jsx(RestoreItemsCard, {}), _jsxs("div", { className: "grid gap-6 2xl:grid-cols-2", children: [_jsx(CodeBrowser, {}), _jsxs(Card, { className: "p-6", children: [_jsxs("h2", { className: "flex items-center gap-2 text-base font-semibold text-slate-900", children: [_jsx(ListTree, { className: "h-4 w-4 text-brand-600", "aria-hidden": true }), " ", t.search] }), _jsx("p", { className: "mb-4 mt-1 text-sm text-slate-500", children: t.searchIntro }), _jsx(ItemClassPreview, {})] })] })] }) }));
}
function SyncCard({ state, canManage }) {
    const sync = useSyncNow();
    const toast = useToast();
    const label = kindLabel(state.kind);
    const run = async () => {
        try {
            const result = await sync.mutateAsync(state.kind);
            toast.success(result.resultCd === '001' ? t.noNews(label) : t.synced(label, result.upserted));
        }
        catch (caught) {
            toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    };
    const failed = state.lastResultCd && !['000', '001'].includes(state.lastResultCd);
    return (_jsxs(Card, { className: "flex flex-col gap-4 p-5 sm:flex-row sm:items-center", children: [_jsxs("div", { className: "min-w-0 flex-1 space-y-1", children: [_jsxs("h2", { className: "flex items-center gap-2 text-base font-semibold text-slate-900", children: [_jsx(Tags, { className: "h-4 w-4 text-brand-600", "aria-hidden": true }), " ", label] }), _jsx("p", { className: "text-sm text-slate-500", children: t.schedule[state.kind] }), _jsxs("p", { className: "text-sm text-slate-700", children: [t.lastSync, ": ", _jsx("span", { className: "font-medium", children: state.lastSyncAt ? new Date(state.lastSyncAt).toLocaleString() : t.never })] }), state.lastResultCd && (_jsxs("p", { className: "flex items-center gap-2 text-sm", children: [_jsxs(Badge, { tone: failed ? 'amber' : 'green', children: [t.lastResult, " ", state.lastResultCd] }), _jsx("span", { className: "truncate text-slate-600", children: state.lastResultMsg })] }))] }), canManage && (_jsx(Button, { variant: "secondary", icon: _jsx(RefreshCw, { className: sync.isPending ? 'h-4 w-4 animate-spin' : 'h-4 w-4', "aria-hidden": true }), disabled: sync.isPending, onClick: () => void run(), children: sync.isPending ? t.syncing : t.syncNow }))] }));
}
/** Settings > RRA data > "Restore items from RRA" (CMSR-35, RRA #64): confirm, run, show the summary. */
function RestoreItemsCard() {
    const r = t.restore;
    const restore = useRestoreItemsFromRra();
    const confirm = useConfirm();
    const toast = useToast();
    const [summary, setSummary] = useState(null);
    const run = async () => {
        const ok = await confirm({ title: r.confirmTitle, message: r.confirmText, confirmLabel: r.confirmButton, danger: false });
        if (!ok)
            return;
        try {
            setSummary(await restore.mutateAsync());
        }
        catch (caught) {
            toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    };
    return (_jsxs(Card, { className: "flex flex-col gap-4 p-5 sm:flex-row sm:items-center", children: [_jsxs("div", { className: "min-w-0 flex-1 space-y-1", children: [_jsxs("h2", { className: "flex items-center gap-2 text-base font-semibold text-slate-900", children: [_jsx(DownloadCloud, { className: "h-4 w-4 text-brand-600", "aria-hidden": true }), " ", r.title] }), _jsx("p", { className: "text-sm text-slate-500", children: r.intro })] }), _jsx(Button, { variant: "secondary", icon: _jsx(DownloadCloud, { className: restore.isPending ? 'h-4 w-4 animate-pulse' : 'h-4 w-4', "aria-hidden": true }), disabled: restore.isPending, onClick: () => void run(), children: restore.isPending ? r.running : r.button }), _jsx(Dialog, { open: summary !== null, onClose: () => setSummary(null), title: r.summaryTitle, className: "max-w-md", children: summary && (_jsxs("div", { className: "space-y-4", children: [_jsxs("dl", { className: "grid grid-cols-[1fr_auto] gap-y-2 text-sm", children: [_jsx("dt", { className: "text-slate-600", children: r.created }), _jsx("dd", { className: "text-right font-semibold", children: summary.created }), _jsx("dt", { className: "text-slate-600", children: r.updated }), _jsx("dd", { className: "text-right font-semibold", children: summary.updated }), _jsx("dt", { className: "text-slate-600", children: r.reclassified }), _jsx("dd", { className: "text-right font-semibold", children: summary.reclassified }), _jsx("dt", { className: "text-slate-600", children: r.skipped }), _jsx("dd", { className: "text-right font-semibold", children: summary.skipped.length })] }), summary.skipped.length > 0 && (_jsx("ul", { className: "max-h-40 space-y-1 overflow-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-600", children: summary.skipped.map((row, index) => (_jsxs("li", { children: [_jsx("span", { className: "font-mono font-semibold", children: row.itemCd ?? '—' }), ": ", row.reason] }, `${row.itemCd ?? 'row'}-${index}`))) })), _jsx("div", { className: "flex justify-end", children: _jsx(Button, { onClick: () => setSummary(null), children: r.close }) })] })) })] }));
}
function CodeBrowser() {
    const classes = useCodeClasses();
    const [selected, setSelected] = useState('');
    const [showInactive, setShowInactive] = useState(false);
    const current = selected || classes.data?.[0]?.cls || '';
    const codes = useRraCodes(current, showInactive);
    const className = (cls, name) => CODE_CLASS_LABELS[cls] ?? name;
    return (_jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "border-b border-slate-100 px-6 py-4", children: [_jsx("h2", { className: "text-base font-semibold text-slate-900", children: t.classes }), _jsx("p", { className: "mt-1 text-sm text-slate-500", children: t.classesIntro })] }), classes.isLoading && _jsx(LoadingState, {}), classes.isError && (_jsx("div", { className: "p-4", children: _jsx(ErrorState, { onRetry: () => void classes.refetch() }) })), classes.data?.length === 0 && _jsx(EmptyState, { message: t.noClasses }), classes.data && classes.data.length > 0 && (_jsxs("div", { className: "grid md:grid-cols-[220px_1fr]", children: [_jsx("ul", { className: "max-h-[420px] overflow-auto border-b border-slate-100 p-2 md:border-b-0 md:border-r", "aria-label": t.classes, children: classes.data.map((row) => (_jsx("li", { children: _jsxs("button", { type: "button", onClick: () => setSelected(row.cls), "aria-current": row.cls === current || undefined, className: `flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${row.cls === current ? 'bg-brand-50 font-semibold text-brand-700' : 'text-slate-700 hover:bg-slate-50'}`, children: [_jsx("span", { className: "font-mono text-xs", children: row.cls }), _jsx("span", { className: "flex-1 truncate", children: className(row.cls, row.name) }), _jsx("span", { className: "text-xs text-slate-400", children: row.codeCount })] }) }, row.cls))) }), _jsxs("div", { className: "min-w-0 p-2", children: [_jsxs("label", { className: "flex items-center gap-2 px-2 py-2 text-sm text-slate-600", children: [_jsx("input", { type: "checkbox", checked: showInactive, onChange: (event) => setShowInactive(event.target.checked) }), t.showInactive] }), codes.isLoading && _jsx(LoadingState, {}), codes.isError && _jsx(ErrorState, { onRetry: () => void codes.refetch() }), codes.data?.length === 0 && _jsx(EmptyState, { message: t.noCodes }), codes.data && codes.data.length > 0 && (_jsx("div", { className: "max-h-[380px] overflow-auto", children: _jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { className: "sticky top-0 bg-white", children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-3 py-2", children: t.columns.cd }), _jsx("th", { className: "px-3 py-2", children: t.columns.name }), _jsx("th", { className: "px-3 py-2", children: t.columns.value }), _jsx("th", { className: "rounded-r-lg px-3 py-2 text-center", children: t.columns.status })] }) }), _jsx("tbody", { children: codes.data.map((code) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsx("td", { className: "px-3 py-2 font-mono text-xs font-semibold text-slate-900", children: code.cd }), _jsx("td", { className: "px-3 py-2 text-slate-700", children: code.name }), _jsx("td", { className: "px-3 py-2 text-slate-500", children: code.userDfnCd1 ?? '—' }), _jsx("td", { className: "px-3 py-2 text-center", children: _jsx(Badge, { tone: code.active ? 'green' : 'slate', children: code.active ? en.common.active : en.common.inactive }) })] }, code.cd))) })] }) }))] })] }))] }));
}
function ItemClassPreview() {
    const [value, setValue] = useState(null);
    return (_jsxs("div", { className: "space-y-3", children: [_jsx(ItemClassPicker, { value: value, onChange: setValue, "aria-label": t.search }), value && (_jsxs("dl", { className: "grid grid-cols-[120px_1fr] gap-y-1 rounded-xl bg-slate-50 p-4 text-sm", children: [_jsx("dt", { className: "text-slate-500", children: t.columns.cd }), _jsx("dd", { className: "font-mono", children: value.code }), _jsx("dt", { className: "text-slate-500", children: t.columns.name }), _jsx("dd", { children: value.name }), _jsx("dt", { className: "text-slate-500", children: CODE_CLASS_LABELS['04'] }), _jsxs("dd", { children: [value.taxTyCd ?? '—', " \u00B7 ", en.rra.itemClassPicker.level(value.level)] })] }))] }));
}
//# sourceMappingURL=RraDataPage.js.map