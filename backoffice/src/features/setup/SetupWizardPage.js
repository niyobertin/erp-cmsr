import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import clsx from 'clsx';
import { Building2, Check, CheckCircle2, Cpu, GitBranch, Info, Loader2, PartyPopper, Rocket, ShieldAlert, Zap, } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError, PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Detail } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useBranchDevices, useBranches, useCompanies, useInitializeDevice, } from '../organisation/api.js';
import { BranchForm } from '../organisation/BranchFormDialog.js';
import { CompanyForm } from '../organisation/CompanyFormDialog.js';
import { DeviceForm } from '../organisation/DeviceFormDialog.js';
import { setupSkip } from './needsSetup.js';
import { useToast } from '../../components/ui/feedback.js';
const STEPS = [
    { key: 'company', icon: Building2 },
    { key: 'branch', icon: GitBranch },
    { key: 'device', icon: Cpu },
    { key: 'done', icon: PartyPopper },
];
/** First-run setup: company → head-office branch → device (+ VSDC initialization) → done. */
export function SetupWizardPage() {
    const companies = useCompanies();
    const { setActiveBranchId } = useAuth();
    const navigate = useNavigate();
    const [step, setStep] = useState(null);
    const [company, setCompany] = useState(null);
    const [branchId, setBranchId] = useState(null);
    const [device, setDevice] = useState(null);
    const existingDevices = useBranchDevices(step === 'device' ? branchId : null);
    // Resuming: the branch already has a device, so show it instead of asking for a new one.
    useEffect(() => {
        if (!device && existingDevices.data?.[0])
            setDevice(existingDevices.data[0]);
    }, [device, existingDevices.data]);
    // Resume where the data stands: an existing company skips step 1.
    useEffect(() => {
        if (step || !companies.data)
            return;
        const existing = companies.data[0] ?? null;
        setCompany(existing);
        setStep(existing ? 'branch' : 'company');
    }, [companies.data, step]);
    const skip = () => {
        setupSkip.skip();
        navigate('/');
    };
    const index = STEPS.findIndex((item) => item.key === step);
    return (_jsx(Can, { permission: PERMISSIONS.SETTINGS_MANAGE, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "mx-auto max-w-4xl space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Rocket, { className: "h-8 w-8" }), title: en.setup.title, description: en.setup.intro, actions: step !== 'done' && (_jsx(Button, { variant: "ghost", onClick: skip, children: en.setup.skip })) }), _jsx(Card, { className: "p-4", children: _jsx("ol", { className: "grid grid-cols-4 gap-2", children: STEPS.map((item, position) => {
                            const Icon = item.icon;
                            const complete = position < index;
                            const current = position === index;
                            return (_jsxs("li", { className: "flex flex-col items-center gap-2 text-center sm:flex-row sm:text-left", children: [_jsx("span", { className: clsx('flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 transition', complete && 'border-emerald-500 bg-emerald-500 text-white', current && 'border-brand-600 bg-brand-50 text-brand-700', !complete && !current && 'border-slate-200 text-slate-400'), "aria-current": current ? 'step' : undefined, children: complete ? (_jsx(Check, { className: "h-5 w-5", "aria-hidden": true })) : (_jsx(Icon, { className: "h-5 w-5", "aria-hidden": true })) }), _jsxs("span", { className: "min-w-0", children: [_jsx("span", { className: "block text-xs text-slate-500", children: en.setup.stepOf(position + 1, STEPS.length) }), _jsx("span", { className: clsx('block truncate text-sm font-semibold', current ? 'text-slate-900' : 'text-slate-600'), children: en.setup.steps[item.key] })] })] }, item.key));
                        }) }) }), companies.isLoading && _jsx(LoadingState, {}), companies.isError && _jsx(ErrorState, { onRetry: () => void companies.refetch() }), step === 'company' && (_jsx(StepCard, { title: en.setup.companyTitle, text: en.setup.companyText, children: _jsx(CompanyForm, { company: null, submitLabel: en.common.continue, onSaved: (saved) => {
                            setCompany(saved);
                            setStep('branch');
                        } }) })), step === 'branch' && company && (_jsx(BranchStep, { company: company, onCreated: (id) => {
                        setBranchId(id);
                        setActiveBranchId(id);
                        setStep('device');
                    } })), step === 'device' && branchId && (_jsx(StepCard, { title: device ? en.setup.initializeTitle : en.setup.deviceTitle, text: en.setup.deviceText, children: device ? (_jsx(InitializeStep, { device: device, onDone: (latest) => {
                            setDevice(latest);
                            setStep('done');
                        } })) : (_jsxs(_Fragment, { children: [_jsx(DeviceForm, { branchId: branchId, onSaved: setDevice }), _jsx("div", { className: "mt-3 text-right", children: _jsx(Button, { variant: "ghost", onClick: () => setStep('done'), children: en.setup.skipDevice }) })] })) })), step === 'done' && (_jsxs(Card, { className: "flex flex-col items-center gap-4 p-10 text-center", children: [_jsx("span", { className: "flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600", children: _jsx(CheckCircle2, { className: "h-9 w-9", "aria-hidden": true }) }), _jsx("h2", { className: "text-xl font-bold text-slate-900", children: en.setup.doneTitle }), _jsx("p", { className: "max-w-lg text-slate-600", children: en.setup.doneText }), !device?.initialized && (_jsxs("p", { className: "flex max-w-lg items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-left text-sm text-amber-800", children: [_jsx(Info, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }), ' ', en.setup.doneDevicePending] })), _jsxs("div", { className: "flex flex-wrap justify-center gap-3", children: [_jsx(Button, { variant: "secondary", onClick: () => navigate(company ? `/settings/companies/${company.id}` : '/settings/companies'), children: en.setup.toSettings }), _jsx(Button, { onClick: () => navigate('/'), children: en.setup.toDashboard })] })] }))] }) }));
}
function StepCard({ title, text, children, }) {
    return (_jsxs(Card, { className: "p-6", children: [_jsx("h2", { className: "text-lg font-bold text-slate-900", children: title }), _jsx("p", { className: "mb-5 mt-1 text-sm text-slate-600", children: text }), children] }));
}
function BranchStep({ company, onCreated, }) {
    const branches = useBranches(company.id);
    const { user } = useAuth();
    // Resuming after a reload: the user already works in one of this company's branches.
    const mine = branches.data?.find((branch) => user?.branchIds.includes(branch.id));
    useEffect(() => {
        if (mine)
            onCreated(mine.id);
    }, [mine, onCreated]);
    if (branches.isLoading || mine)
        return _jsx(LoadingState, {});
    if (branches.isError)
        return _jsx(ErrorState, { onRetry: () => void branches.refetch() });
    // Someone else already set this company up: this user cannot assign themselves (Users is CMSR-24).
    if (branches.data && branches.data.length > 0) {
        return (_jsx(StepCard, { title: en.setup.branchTitle, text: en.setup.branchExists(company.legalName), children: _jsx(Link, { to: `/settings/companies/${company.id}`, className: "text-sm font-semibold text-brand-600 hover:underline", children: en.setup.toSettings }) }));
    }
    return (_jsxs(StepCard, { title: en.setup.branchTitle, text: en.setup.branchText, children: [_jsxs("p", { className: "mb-4 text-sm text-slate-500", children: [company.legalName, " \u00B7 TIN ", _jsx("code", { children: company.tin })] }), _jsx(BranchForm, { companyId: company.id, branch: null, firstBranch: true, submitLabel: en.common.continue, onSaved: (branch) => onCreated(branch.id) })] }));
}
function InitializeStep({ device, onDone, }) {
    const initialize = useInitializeDevice(device.id);
    const toast = useToast();
    const result = initialize.data ?? device;
    const failure = initialize.error instanceof ApiClientError ? initialize.error : null;
    const rraCode = failure?.details?.rraResultCd;
    return (_jsxs("div", { className: "space-y-5", children: [_jsxs("dl", { className: "grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-3", children: [_jsx(Detail, { label: en.org.fields.tin, value: device.tin, mono: true }), _jsx(Detail, { label: en.branches.fields.bhfId, value: device.bhfId, mono: true }), _jsx(Detail, { label: en.devices.fields.deviceSerial, value: device.deviceSerial, mono: true })] }), result.initialized ? (_jsxs(_Fragment, { children: [_jsxs("dl", { className: "grid gap-4 sm:grid-cols-3", children: [_jsx(Detail, { label: en.init.fields.sdcId, value: result.sdcId, mono: true }), _jsx(Detail, { label: en.init.fields.mrcNo, value: result.mrcNo, mono: true }), _jsx(Detail, { label: en.init.fields.dvcId, value: result.dvcId, mono: true })] }), _jsx("div", { className: "text-right", children: _jsx(Button, { onClick: () => onDone(result), children: en.common.continue }) })] })) : (_jsxs(_Fragment, { children: [failure && (_jsxs("div", { role: "alert", className: "space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800", children: [_jsxs("p", { className: "flex items-center gap-2 font-semibold", children: [_jsx(ShieldAlert, { className: "h-4 w-4", "aria-hidden": true }), " ", en.init.failed, rraCode && _jsx(Badge, { tone: "slate", children: en.init.rraCode(rraCode) })] }), _jsx("p", { children: failure.message }), en.init.guidance[failure.code] && (_jsx("p", { className: "text-red-700", children: en.init.guidance[failure.code] }))] })), _jsxs("div", { className: "flex flex-wrap justify-end gap-3", children: [_jsx(Button, { variant: "ghost", onClick: () => onDone(result), children: en.setup.skipDevice }), _jsx(Button, { disabled: initialize.isPending, icon: initialize.isPending ? (_jsx(Loader2, { className: "h-4 w-4 animate-spin" })) : (_jsx(Zap, { className: "h-4 w-4" })), onClick: () => initialize.mutate(undefined, { onSuccess: () => toast.success(en.init.success) }), children: initialize.isPending ? en.init.running : en.init.button })] })] }))] }));
}
//# sourceMappingURL=SetupWizardPage.js.map