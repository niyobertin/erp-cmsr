import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { ArrowLeft, CheckCircle2, Cpu, Info, Loader2, ShieldAlert, Zap } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ApiClientError, PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useDevice, useInitializeDevice } from '../organisation/api.js';
import { useToast } from '../../components/ui/feedback.js';
import { ReceiptCountersPanel } from './ReceiptCountersPanel.js';
function rraDetails(error) {
    if (!(error instanceof ApiClientError))
        return {};
    const details = (error.details ?? {});
    return { code: error.code, rraResultCd: details.rraResultCd, rraResultMsg: details.rraResultMsg };
}
/** Runs /initializer/selectInitInfo for one device and shows what RRA returned. */
export function DeviceInitializationPage() {
    const deviceId = useParams().deviceId ?? '';
    const device = useDevice(deviceId);
    const initialize = useInitializeDevice(deviceId);
    const toast = useToast();
    const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
    if (device.isLoading)
        return _jsx(LoadingState, {});
    if (device.isError || !device.data)
        return (_jsx(ErrorState, { message: device.error?.message ?? en.common.error, onRetry: () => void device.refetch() }));
    const d = device.data;
    const failure = initialize.error ? rraDetails(initialize.error) : null;
    return (_jsx(Can, { permission: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsxs(Link, { to: `/settings/companies/${d.companyId}`, className: "inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline", children: [_jsx(ArrowLeft, { className: "h-4 w-4", "aria-hidden": true }), " ", en.init.backToBranches] }), _jsx(PageHeader, { icon: _jsx(Cpu, { className: "h-8 w-8" }), title: en.init.title, description: en.init.intro }), _jsxs("div", { className: "grid gap-6 lg:grid-cols-2", children: [_jsxs(Card, { className: "space-y-5 p-6", children: [_jsxs("div", { className: "flex items-center justify-between gap-3", children: [_jsx("h2", { className: "text-base font-semibold text-slate-900", children: en.init.identity }), _jsx(Badge, { tone: d.initialized ? 'green' : 'amber', children: d.initialized ? en.devices.initialized : en.devices.notInitialized })] }), _jsxs("dl", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Detail, { label: en.org.fields.tin, value: d.tin, mono: true }), _jsx(Detail, { label: en.branches.fields.bhfId, value: d.bhfId, mono: true }), _jsx(Detail, { label: en.devices.fields.deviceSerial, value: d.deviceSerial, mono: true }), _jsx(Detail, { label: en.devices.fields.environment, value: en.devices.environments[d.environment] }), _jsx(Detail, { label: en.org.columns.company, value: d.companyName }), _jsx(Detail, { label: en.branches.columns.branch, value: d.branchName }), _jsx("div", { className: "sm:col-span-2", children: _jsx(Detail, { label: en.devices.fields.vsdcBaseUrl, value: d.vsdcBaseUrl, mono: true }) })] })] }), d.initialized ? (_jsxs(Card, { className: "space-y-5 p-6", children: [_jsxs("p", { role: "status", className: "flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800", children: [_jsx(CheckCircle2, { className: "h-4 w-4 shrink-0", "aria-hidden": true }), ' ', initialize.isSuccess ? en.init.success : en.init.alreadyDone] }), _jsx("h2", { className: "text-base font-semibold text-slate-900", children: en.init.result }), _jsxs("dl", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Detail, { label: en.init.fields.sdcId, value: d.sdcId, mono: true }), _jsx(Detail, { label: en.init.fields.mrcNo, value: d.mrcNo, mono: true }), _jsx(Detail, { label: en.init.fields.dvcId, value: d.dvcId, mono: true }), _jsx(Detail, { label: en.init.fields.initializedAt, value: d.initializedAt ? new Date(d.initializedAt).toLocaleString() : null }), _jsx(Detail, { label: en.init.fields.lastSaleInvcNo, value: d.lastSaleInvcNo }), _jsx(Detail, { label: en.init.fields.lastSaleRcptNo, value: d.lastSaleRcptNo }), _jsx(Detail, { label: en.init.fields.lastPchsInvcNo, value: d.lastPchsInvcNo })] })] })) : (_jsxs(Card, { className: "space-y-5 p-6", children: [_jsx("ul", { className: "space-y-2.5", children: en.init.steps.map((step) => (_jsxs("li", { className: "flex items-start gap-2.5 text-sm text-slate-700", children: [_jsx(Info, { className: "mt-0.5 h-4 w-4 shrink-0 text-brand-600", "aria-hidden": true }), " ", step] }, step))) }), failure && (_jsxs("div", { role: "alert", className: "space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800", children: [_jsxs("p", { className: "flex items-center gap-2 font-semibold", children: [_jsx(ShieldAlert, { className: "h-4 w-4", "aria-hidden": true }), " ", en.init.failed, failure.rraResultCd && (_jsx(Badge, { tone: "slate", children: en.init.rraCode(failure.rraResultCd) }))] }), _jsx("p", { children: initialize.error?.message }), failure.code && en.init.guidance[failure.code] && (_jsx("p", { className: "text-red-700", children: en.init.guidance[failure.code] }))] })), canManage ? (_jsx(Button, { size: "lg", className: "w-full", disabled: initialize.isPending, icon: initialize.isPending ? (_jsx(Loader2, { className: "h-5 w-5 animate-spin" })) : (_jsx(Zap, { className: "h-5 w-5" })), onClick: () => initialize.mutate(undefined, {
                                        onSuccess: () => toast.success(en.init.success),
                                    }), children: initialize.isPending ? en.init.running : en.init.button })) : (_jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }))] }))] }), d.initializedAt && _jsx(ReceiptCountersPanel, { deviceId: d.id })] }) }));
}
//# sourceMappingURL=DeviceInitializationPage.js.map