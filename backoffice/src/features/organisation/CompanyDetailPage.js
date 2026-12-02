import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { ArrowLeft, Building2, CheckCircle2, Cpu, GitBranch, History, MapPin, Pencil, Plus, RefreshCw, TriangleAlert, Zap, } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiClientError, PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatCard, } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useBranchDevices, useBranches, useCompany } from './api.js';
import { BranchFormDialog } from './BranchFormDialog.js';
import { CompanyFormDialog } from './CompanyFormDialog.js';
import { DeviceFormDialog } from './DeviceFormDialog.js';
import { useToast } from '../../components/ui/feedback.js';
import { useCompanySync, useCompanySyncStates } from '../notices/api.js';
/** Why a branch is flagged against RRA (CMSR-27). */
function mismatchReason(branch) {
    if (!branch.rraSyncedAt)
        return en.branches.rra.unknownTitle;
    if (branch.active && branch.rraStatusCode && branch.rraStatusCode !== '01')
        return en.branches.rra.closedTitle(branch.rraStatusCode);
    return en.branches.rra.hqTitle;
}
function RraBadge({ branch }) {
    if (branch.rraMismatch)
        return (_jsxs("span", { title: mismatchReason(branch), children: [_jsxs(Badge, { tone: "amber", children: [_jsx(TriangleAlert, { className: "mr-1 inline h-3 w-3", "aria-hidden": true }), en.branches.rra.mismatch] }), _jsx("span", { className: "sr-only", children: mismatchReason(branch) })] }));
    if (!branch.rraSyncedAt)
        return _jsx(Badge, { tone: "slate", children: en.branches.rra.notSynced });
    return (_jsx("span", { title: en.branches.rra.lastSync(new Date(branch.rraSyncedAt).toLocaleString()), children: _jsx(Badge, { tone: "green", children: en.branches.rra.inSync }) }));
}
/** "Sync with RRA" plus the last branch-list sync time (CMSR-27). */
function BranchSyncStatus({ canManage }) {
    const states = useCompanySyncStates();
    const sync = useCompanySync();
    const toast = useToast();
    const state = states.data?.find((row) => row.kind === 'branches');
    const failed = state?.lastResultCd && !['000', '001'].includes(state.lastResultCd);
    const status = failed
        ? en.branches.rra.failed(state.lastResultCd)
        : state?.lastSyncAt
            ? en.branches.rra.lastSync(new Date(state.lastSyncAt).toLocaleString())
            : en.branches.rra.never;
    return (_jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [_jsx("span", { className: clsx('text-xs', failed ? 'text-amber-700' : 'text-slate-500'), title: en.branches.rra.schedule, children: states.data ? status : '' }), canManage && (_jsx(Button, { size: "sm", variant: "secondary", disabled: sync.isPending, icon: _jsx(RefreshCw, { className: clsx('h-4 w-4', sync.isPending && 'animate-spin') }), onClick: async () => {
                    try {
                        const result = await sync.mutateAsync('branches');
                        toast.success(result.resultCd === '001'
                            ? en.branches.rra.noNews
                            : en.branches.rra.synced(result.created, result.mismatches ?? 0));
                    }
                    catch (caught) {
                        toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
                    }
                }, children: sync.isPending ? en.branches.rra.syncing : en.branches.rra.syncNow }))] }));
}
const place = (branch) => [branch.district, branch.sector, branch.location].filter(Boolean).join(', ') || '—';
/** One company: its details, its branches, and the devices of the selected branch. */
export function CompanyDetailPage() {
    const companyId = useParams().companyId ?? '';
    const company = useCompany(companyId);
    const branches = useBranches(companyId);
    const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
    const [selectedId, setSelectedId] = useState(null);
    const [editing, setEditing] = useState({ kind: 'none' });
    const toast = useToast();
    // Select the first branch once branches load.
    useEffect(() => {
        if (!selectedId && branches.data?.[0])
            setSelectedId(branches.data[0].id);
    }, [branches.data, selectedId]);
    const selected = branches.data?.find((branch) => branch.id === selectedId) ?? null;
    const deviceTotal = branches.data?.reduce((sum, branch) => sum + branch.deviceCount, 0) ?? 0;
    const mismatchCount = branches.data?.filter((branch) => branch.rraMismatch).length ?? 0;
    const close = () => setEditing({ kind: 'none' });
    if (company.isLoading)
        return _jsx(LoadingState, {});
    if (company.isError || !company.data) {
        return (_jsx(ErrorState, { message: company.error?.message ?? en.common.error, onRetry: () => void company.refetch() }));
    }
    const c = company.data;
    return (_jsx(Can, { permission: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsxs(Link, { to: "/settings/companies", className: "inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline", children: [_jsx(ArrowLeft, { className: "h-4 w-4", "aria-hidden": true }), " ", en.org.title] }), _jsx(PageHeader, { icon: _jsx(Building2, { className: "h-8 w-8" }), title: c.legalName, description: `${c.tradeName} · TIN ${c.tin}`, actions: canManage && (_jsx(Button, { variant: "secondary", icon: _jsx(Pencil, { className: "h-4 w-4" }), onClick: () => setEditing({ kind: 'company' }), children: en.org.editCompany })) }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-3", children: [_jsx(StatCard, { tone: "blue", icon: _jsx(GitBranch, { className: "h-6 w-6" }), value: branches.data?.length ?? '—', label: en.org.stats.branches }), _jsx(StatCard, { tone: "violet", icon: _jsx(Cpu, { className: "h-6 w-6" }), value: branches.data ? deviceTotal : '—', label: en.devices.title }), _jsx(StatCard, { tone: c.vatRegistered ? 'green' : 'slate', icon: _jsx(CheckCircle2, { className: "h-6 w-6" }), value: c.vatRegistered ? en.common.yes : en.common.no, label: en.org.stats.vat })] }), _jsxs(Card, { className: "p-6", children: [_jsxs("div", { className: "mb-4 flex items-center justify-between gap-3", children: [_jsx("h2", { className: "text-base font-semibold text-slate-900", children: en.org.company }), _jsx(Can, { permission: PERMISSIONS.AUDIT_VIEW, children: _jsxs(Link, { to: `/audit-logs?entity=Company&entityId=${c.id}`, className: "inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline", children: [_jsx(History, { className: "h-4 w-4", "aria-hidden": true }), " ", en.roles.auditTrail] }) })] }), _jsxs("dl", { className: "grid gap-4 sm:grid-cols-2 lg:grid-cols-4", children: [_jsx(Detail, { label: en.org.fields.tin, value: c.tin, mono: true }), _jsx(Detail, { label: en.org.fields.legalName, value: c.legalName }), _jsx(Detail, { label: en.org.fields.tradeName, value: c.tradeName }), _jsx(Detail, { label: en.org.fields.currency, value: c.currency }), _jsx(Detail, { label: en.org.fields.addressLine(1), value: c.addressLine1 }), _jsx(Detail, { label: en.org.fields.addressLine(2), value: c.addressLine2 }), _jsx(Detail, { label: en.org.fields.addressLine(3), value: c.addressLine3 }), _jsx(Detail, { label: en.org.fields.phone, value: c.phone })] })] }), _jsxs("div", { className: "grid gap-6 2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]", children: [_jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4", children: [_jsx("h2", { className: "text-base font-semibold text-slate-900", children: en.branches.title }), _jsxs("div", { className: "flex flex-wrap items-center justify-end gap-2", children: [_jsx(BranchSyncStatus, { canManage: canManage }), canManage && (_jsx(Button, { size: "sm", icon: _jsx(Plus, { className: "h-4 w-4" }), onClick: () => setEditing({ kind: 'branch', branch: null }), children: en.branches.newBranch }))] })] }), mismatchCount > 0 && (_jsxs("div", { role: "alert", className: "mx-4 mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800", children: [_jsx(TriangleAlert, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }), en.branches.rra.mismatchWarning(mismatchCount)] })), _jsxs("div", { className: "p-2", children: [branches.isLoading && _jsx(LoadingState, {}), branches.isError && _jsx(ErrorState, { onRetry: () => void branches.refetch() }), branches.data?.length === 0 && _jsx(EmptyState, { message: en.branches.empty }), branches.data && branches.data.length > 0 && (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full min-w-[680px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: en.branches.columns.branch }), _jsx("th", { className: "px-4 py-3", children: en.branches.columns.location }), _jsx("th", { className: "px-4 py-3 text-center", children: en.branches.columns.devices }), _jsx("th", { className: "px-4 py-3 text-center", children: en.branches.columns.status }), _jsx("th", { className: "px-4 py-3 text-center", children: en.branches.columns.rra }), _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: en.branches.columns.actions })] }) }), _jsx("tbody", { children: branches.data.map((branch) => {
                                                            const active = branch.id === selectedId;
                                                            return (_jsxs("tr", { onClick: () => setSelectedId(branch.id), "aria-selected": active, className: clsx('cursor-pointer border-b border-slate-100 transition last:border-0', active ? 'bg-brand-50/70' : 'hover:bg-slate-50'), children: [_jsx("td", { className: clsx('px-4 py-3', active && 'rounded-l-lg'), children: _jsxs("span", { className: "flex items-center gap-2.5", children: [_jsx("code", { className: "rounded-md bg-slate-100 px-1.5 py-0.5 text-slate-700", children: branch.bhfId }), _jsx("span", { className: "font-semibold text-slate-900", children: branch.name }), branch.isHq && _jsx(Badge, { children: en.branches.hq })] }) }), _jsx("td", { className: "px-4 py-3 text-slate-600", children: _jsxs("span", { className: "flex items-center gap-1.5", children: [_jsx(MapPin, { className: "h-3.5 w-3.5 shrink-0 text-slate-400", "aria-hidden": true }), ' ', place(branch)] }) }), _jsx("td", { className: "px-4 py-3 text-center tabular-nums text-slate-700", children: branch.deviceCount }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx(Badge, { tone: branch.active ? 'green' : 'slate', children: branch.active ? en.common.active : en.common.inactive }) }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx(RraBadge, { branch: branch }) }), _jsx("td", { className: clsx('px-4 py-3 text-center', active && 'rounded-r-lg'), children: canManage && (_jsx("button", { type: "button", "aria-label": `${en.branches.editBranch}: ${branch.name}`, title: en.branches.editBranch, onClick: (event) => {
                                                                                event.stopPropagation();
                                                                                setEditing({ kind: 'branch', branch });
                                                                            }, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600", children: _jsx(Pencil, { className: "h-4 w-4" }) })) })] }, branch.id));
                                                        }) })] }) }))] })] }), _jsx(DevicesPanel, { branch: selected, canManage: canManage, onAdd: () => setEditing({ kind: 'device' }) })] }), _jsx(CompanyFormDialog, { open: editing.kind === 'company', company: c, onClose: close, onSaved: () => {
                        close();
                        toast.success(en.org.saved);
                        void company.refetch();
                    } }), _jsx(BranchFormDialog, { open: editing.kind === 'branch', companyId: companyId, branch: editing.kind === 'branch' ? editing.branch : null, firstBranch: branches.data?.length === 0, onClose: close, onSaved: (branch) => {
                        close();
                        toast.success(en.branches.saved);
                        setSelectedId(branch.id);
                    } }), selected && (_jsx(DeviceFormDialog, { open: editing.kind === 'device', branchId: selected.id, onClose: close, onSaved: () => {
                        close();
                        toast.success(en.devices.saved);
                    } }))] }) }));
}
function DevicesPanel({ branch, canManage, onAdd, }) {
    const devices = useBranchDevices(branch?.id ?? null);
    const navigate = useNavigate();
    return (_jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4", children: [_jsx("h2", { className: "truncate text-base font-semibold text-slate-900", children: branch ? en.devices.of(branch.name) : en.devices.title }), canManage && branch?.active && (_jsx(Button, { size: "sm", variant: "secondary", icon: _jsx(Plus, { className: "h-4 w-4" }), onClick: onAdd, children: en.devices.newDevice }))] }), _jsxs("div", { className: "p-3", children: [!branch && _jsx(EmptyState, { message: en.devices.pick }), branch && devices.isLoading && _jsx(LoadingState, {}), devices.isError && _jsx(ErrorState, { onRetry: () => void devices.refetch() }), devices.data?.length === 0 && _jsx(EmptyState, { message: en.devices.empty }), _jsx("ul", { className: "space-y-2", children: devices.data?.map((device) => (_jsxs("li", { className: "flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3", children: [_jsx("span", { className: clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', device.initialized
                                        ? 'bg-emerald-50 text-emerald-600'
                                        : 'bg-amber-50 text-amber-600'), children: _jsx(Cpu, { className: "h-5 w-5", "aria-hidden": true }) }), _jsxs("div", { className: "min-w-0 flex-1", children: [_jsx("p", { className: "truncate font-mono text-sm font-semibold text-slate-900", children: device.deviceSerial }), _jsxs("p", { className: "truncate text-xs text-slate-500", children: [device.sdcId ?? device.vsdcBaseUrl, " \u00B7", ' ', en.devices.environments[device.environment]] })] }), _jsx(Badge, { tone: device.initialized ? 'green' : 'amber', children: device.initialized ? en.devices.initialized : en.devices.notInitialized }), _jsx(Button, { size: "sm", variant: device.initialized || !canManage ? 'ghost' : 'primary', icon: device.initialized || !canManage ? undefined : _jsx(Zap, { className: "h-4 w-4" }), onClick: () => navigate(`/settings/devices/${device.id}`), children: device.initialized || !canManage ? en.devices.details : en.devices.initialize })] }, device.id))) })] })] }));
}
//# sourceMappingURL=CompanyDetailPage.js.map