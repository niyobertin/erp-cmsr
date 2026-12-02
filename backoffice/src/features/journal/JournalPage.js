import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import clsx from 'clsx';
import { BookLock, ChevronLeft, ChevronRight, Download, Eye, ShieldCheck, ShieldX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { JOURNAL_LABELS, JOURNAL_PERMISSIONS } from '@cmsr/shared';
import { Can, ReceiptPreview } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Detail } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { downloadJournalZip, useJournal, useJournalDevices, useJournalEntry, useVerifyJournal } from './api.js';
const t = en.journal;
const PAGE_SIZE = 25;
const formatDateTime = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(iso));
/** Reports › Electronic journal (CMSR-81): every printed slip as stored, hash-chained per device. */
export function JournalPage() {
    const [deviceId, setDeviceId] = useState('');
    const [label, setLabel] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [page, setPage] = useState(1);
    const [openId, setOpenId] = useState(null);
    const [verified, setVerified] = useState(null);
    const [exporting, setExporting] = useState(false);
    const toast = useToast();
    const devices = useJournalDevices();
    const verify = useVerifyJournal();
    useEffect(() => setPage(1), [deviceId, label, from, to]);
    useEffect(() => setVerified(null), [deviceId]);
    useEffect(() => {
        if (!deviceId && devices.data?.data.length === 1)
            setDeviceId(devices.data.data[0].id);
    }, [deviceId, devices.data]);
    const journal = useJournal({ deviceId: deviceId || undefined, label: label || undefined, from: from || undefined, to: to || undefined, page, pageSize: PAGE_SIZE });
    const total = journal.data?.total ?? 0;
    const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const last = Math.min(page * PAGE_SIZE, total);
    const runVerify = async () => {
        if (!deviceId)
            return;
        try {
            setVerified(await verify.mutateAsync(deviceId));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    const runExport = async () => {
        setExporting(true);
        try {
            await downloadJournalZip({ deviceId: deviceId || undefined, from: from || undefined, to: to || undefined });
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
        finally {
            setExporting(false);
        }
    };
    return (_jsx(Can, { permission: JOURNAL_PERMISSIONS, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(BookLock, { className: "h-8 w-8" }), title: t.title, description: t.intro, actions: _jsxs("div", { className: "flex flex-wrap gap-2", children: [_jsx(Button, { size: "lg", variant: "secondary", icon: _jsx(ShieldCheck, { className: "h-5 w-5" }), disabled: !deviceId || verify.isPending, title: deviceId ? undefined : t.pickDevice, onClick: () => void runVerify(), children: verify.isPending ? t.verifying : t.verify }), _jsx(Button, { size: "lg", icon: _jsx(Download, { className: "h-5 w-5" }), disabled: exporting, onClick: () => void runExport(), children: exporting ? t.exporting : t.export })] }) }), verified && (_jsxs("div", { role: "status", className: clsx('flex items-start gap-3 rounded-xl px-4 py-3 text-sm', verified.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'), children: [verified.ok ? _jsx(ShieldCheck, { className: "mt-0.5 h-5 w-5 shrink-0", "aria-hidden": true }) : _jsx(ShieldX, { className: "mt-0.5 h-5 w-5 shrink-0", "aria-hidden": true }), _jsx("span", { children: verified.ok ? t.verifyOk(verified.checked) : t.verifyBroken(verified.firstBrokenId ?? '?', verified.checked) }), !verified.ok && verified.firstBrokenId && (_jsx("button", { type: "button", className: "ml-auto font-semibold underline", onClick: () => setOpenId(verified.firstBrokenId), children: t.openBroken }))] })), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-end gap-3 border-b border-slate-100 p-4", children: [_jsx(SearchSelect, { className: "w-64", "aria-label": t.device, value: deviceId, onChange: setDeviceId, options: [
                                        { value: '', label: t.allDevices },
                                        ...(devices.data?.data ?? []).map((device) => ({ value: device.id, label: `${device.deviceSerial} · ${device.branchName} (${device.bhfId})` })),
                                    ] }), _jsx(SearchSelect, { className: "w-44", "aria-label": t.label, value: label, onChange: (next) => setLabel(next), options: [{ value: '', label: t.allLabels }, ...JOURNAL_LABELS.map((value) => ({ value, label: `${value} · ${t.labels[value]}` }))] }), _jsxs("label", { className: "text-sm text-slate-600", children: [_jsx("span", { className: "mb-1 block text-xs font-medium", children: t.from }), _jsx("input", { type: "date", className: "field-input", value: from, max: to || undefined, onChange: (event) => setFrom(event.target.value) })] }), _jsxs("label", { className: "text-sm text-slate-600", children: [_jsx("span", { className: "mb-1 block text-xs font-medium", children: t.to }), _jsx("input", { type: "date", className: "field-input", value: to, min: from || undefined, onChange: (event) => setTo(event.target.value) })] })] }), _jsxs("div", { className: "p-2", children: [journal.isLoading && _jsx(LoadingState, {}), journal.isError && _jsx(ErrorState, { message: journal.error.message, onRetry: () => void journal.refetch() }), journal.data?.data.length === 0 && _jsx(EmptyState, { message: t.empty }), journal.data && journal.data.data.length > 0 && (_jsx("div", { className: clsx('overflow-x-auto transition-opacity', journal.isPlaceholderData && 'opacity-60'), children: _jsxs("table", { className: "w-full min-w-[860px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: "#" }), _jsx("th", { className: "px-4 py-3", children: t.columns.date }), _jsx("th", { className: "px-4 py-3", children: t.columns.label }), _jsx("th", { className: "px-4 py-3", children: t.columns.device }), _jsx("th", { className: "px-4 py-3", children: t.columns.content }), _jsx("th", { className: "px-4 py-3", children: t.columns.hash }), _jsx("th", { className: "rounded-r-lg px-4 py-3" })] }) }), _jsx("tbody", { children: journal.data.data.map((row) => (_jsxs("tr", { className: clsx('border-b border-slate-100 last:border-0', verified && !verified.ok && verified.firstBrokenId === row.id && 'bg-red-50'), children: [_jsx("td", { className: "px-4 py-3 font-mono text-xs text-slate-500", children: row.id }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 text-slate-600", children: formatDateTime(row.createdAt) }), _jsx("td", { className: "px-4 py-3", children: _jsx(Badge, { tone: row.label === 'NS' ? 'green' : row.label.startsWith('N') ? 'amber' : 'slate', children: row.label }) }), _jsx("td", { className: "whitespace-nowrap px-4 py-3 font-mono text-xs", children: row.deviceSerial }), _jsx("td", { className: "max-w-[320px] truncate px-4 py-3 text-slate-700", title: row.preview, children: row.preview }), _jsxs("td", { className: "px-4 py-3 font-mono text-xs text-slate-500", title: row.hash, children: [row.hash.slice(0, 12), "\u2026"] }), _jsx("td", { className: "px-4 py-3 text-right", children: _jsx(IconAction, { label: t.open(row.id), onClick: () => setOpenId(row.id), children: _jsx(Eye, { className: "h-4 w-4" }) }) })] }, row.id))) })] }) }))] }), total > 0 && (_jsxs("div", { className: "flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: t.page(first, last, total) }), _jsxs("span", { className: "flex gap-1.5", children: [_jsx(IconAction, { label: t.previous, disabled: page === 1, onClick: () => setPage((value) => value - 1), children: _jsx(ChevronLeft, { className: "h-4 w-4" }) }), _jsx(IconAction, { label: t.next, disabled: last >= total, onClick: () => setPage((value) => value + 1), children: _jsx(ChevronRight, { className: "h-4 w-4" }) })] })] }))] }), _jsx(EntryDrawer, { id: openId, onClose: () => setOpenId(null) })] }) }));
}
function EntryDrawer({ id, onClose }) {
    const entry = useJournalEntry(id);
    const row = entry.data;
    return (_jsx(Drawer, { open: Boolean(id), onClose: onClose, title: row ? t.entryTitle(row.id, row.label) : t.title, className: "max-w-xl", children: _jsxs("div", { className: "space-y-5 p-5", children: [entry.isLoading && _jsx(LoadingState, {}), entry.isError && _jsx(ErrorState, { message: entry.error.message }), row && (_jsxs(_Fragment, { children: [_jsxs("dl", { className: "grid grid-cols-2 gap-4", children: [_jsx(Detail, { label: t.columns.date, value: formatDateTime(row.createdAt) }), _jsx(Detail, { label: t.columns.device, value: row.deviceSerial, mono: true }), _jsx(Detail, { label: t.prevHash, value: _jsx("span", { title: row.prevHash, children: row.prevHash }), mono: true }), _jsx(Detail, { label: t.columns.hash, value: _jsx("span", { title: row.hash, children: row.hash }), mono: true })] }), _jsx("p", { className: "text-xs text-slate-500", children: t.exactNote }), _jsx("div", { className: "flex justify-center rounded-xl bg-slate-100 p-4", children: _jsx(ReceiptPreview, { text: row.text, width: row.text.split('\n').some((line) => line.length > 40) ? 48 : 40, className: "shadow-sm" }) })] }))] }) }));
}
function IconAction({ label, onClick, disabled, children }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40", children: children }));
}
//# sourceMappingURL=JournalPage.js.map