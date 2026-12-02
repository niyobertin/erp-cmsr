import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Hash, Package, Percent, Printer, Save, SlidersHorizontal, Tag } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, PERMISSIONS, SETTING_DEFINITIONS, } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatCard, } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useSettings, useTaxRates, useUpdateSetting, useVersion } from './api.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
export function SystemSettingsPage() {
    const settings = useSettings();
    const taxRates = useTaxRates();
    const version = useVersion();
    const canManage = usePermission(PERMISSIONS.SETTINGS_MANAGE);
    const toast = useToast();
    return (_jsx(Can, { permission: [PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(SlidersHorizontal, { className: "h-8 w-8" }), title: en.system.title, description: en.system.intro }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2 xl:grid-cols-4", children: [_jsx(StatCard, { tone: "blue", icon: _jsx(Tag, { className: "h-6 w-6" }), value: version.data?.cisName ?? '—', label: en.system.cisName }), _jsx(StatCard, { tone: "green", icon: _jsx(Hash, { className: "h-6 w-6" }), value: version.data?.cisVersion ?? '—', label: en.system.version }), _jsx(StatCard, { tone: "violet", icon: _jsx(Package, { className: "h-6 w-6" }), value: version.data?.softwareVersion ?? '—', label: en.system.softwareVersion }), _jsx(StatCard, { tone: "slate", icon: _jsx(Printer, { className: "h-6 w-6" }), value: settings.data ? en.system.width(settings.data.receiptWidth) : '—', label: en.system.keys.receiptWidth ?? '' })] }), !canManage && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs("div", { className: "grid gap-6 2xl:grid-cols-2", children: [_jsxs(Card, { className: "p-6", children: [_jsx("h2", { className: "mb-4 text-base font-semibold text-slate-900", children: en.system.settings }), settings.isLoading && _jsx(LoadingState, {}), settings.isError && _jsx(ErrorState, { onRetry: () => void settings.refetch() }), settings.data && (_jsx("div", { className: "divide-y divide-slate-100", children: Object.keys(SETTING_DEFINITIONS).map((key) => (_jsx(SettingRow, { settingKey: key, current: settings.data[key], disabled: !canManage, onSaved: toast.success }, key))) }))] }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "border-b border-slate-100 px-6 py-4", children: [_jsxs("h2", { className: "flex items-center gap-2 text-base font-semibold text-slate-900", children: [_jsx(Percent, { className: "h-4 w-4 text-brand-600", "aria-hidden": true }), " ", en.system.taxRates] }), _jsx("p", { className: "mt-1 text-sm text-slate-500", children: en.system.taxIntro })] }), _jsxs("div", { className: "p-2", children: [taxRates.isLoading && _jsx(LoadingState, {}), taxRates.isError && _jsx(ErrorState, { onRetry: () => void taxRates.refetch() }), taxRates.data?.length === 0 && _jsx(EmptyState, { message: en.system.noTaxRates }), taxRates.data && taxRates.data.length > 0 && (_jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: en.system.taxColumns.code }), _jsx("th", { className: "px-4 py-3", children: en.system.taxColumns.name }), _jsx("th", { className: "px-4 py-3 text-right", children: en.system.taxColumns.rate }), _jsx("th", { className: "px-4 py-3 text-center", children: en.system.taxColumns.source }), _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: en.system.taxColumns.status })] }) }), _jsx("tbody", { children: taxRates.data.map((rate) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsx("td", { className: "px-4 py-3", children: _jsx("span", { className: "inline-flex h-7 w-7 items-center justify-center rounded-md bg-brand-50 font-bold text-brand-700", children: rate.code }) }), _jsx("td", { className: "px-4 py-3 text-slate-700", children: rate.name }), _jsxs("td", { className: "px-4 py-3 text-right font-semibold tabular-nums text-slate-900", children: [rate.rate, "%"] }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx(Badge, { tone: rate.source === 'RRA' ? 'green' : 'amber', children: en.system.source[rate.source] }) }), _jsx("td", { className: "px-4 py-3 text-center", children: _jsx(Badge, { tone: rate.active ? 'green' : 'slate', children: rate.active ? en.common.active : en.common.inactive }) })] }, rate.code))) })] }))] })] })] })] }) }));
}
/** One setting: its input, a required reason, and Save. The value is validated with the shared schema. */
function SettingRow({ settingKey, current, disabled, onSaved, }) {
    const update = useUpdateSetting();
    const [draft, setDraft] = useState(current === null ? '' : String(current));
    const [reason, setReason] = useState('');
    const [error, setError] = useState(null);
    const label = en.system.keys[settingKey] ?? settingKey;
    const changed = draft !== (current === null ? '' : String(current));
    const toValue = () => {
        if (settingKey === 'receiptWidth')
            return Number(draft);
        if (settingKey === 'defaultWarehouseId')
            return draft.trim() || null;
        if (settingKey === 'requireMobileWithoutTin')
            return draft === 'true';
        return draft;
    };
    const save = async () => {
        setError(null);
        const parsed = SETTING_DEFINITIONS[settingKey].schema.safeParse(toValue());
        if (!parsed.success)
            return setError(parsed.error.issues[0]?.message ?? en.common.error);
        if (reason.trim().length < 3)
            return setError('Give a reason of at least 3 characters');
        try {
            await update.mutateAsync({ key: settingKey, value: parsed.data, reason: reason.trim() });
            setReason('');
            onSaved(en.system.saved(label));
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    };
    return (_jsxs("div", { className: "grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-2", children: [_jsx(Field, { label: label, hint: en.system.hints[settingKey], error: error ?? undefined, children: settingKey === 'receiptWidth' ? (_jsx(SearchSelect, { value: draft, disabled: disabled, onChange: setDraft, options: [58, 80].map((mm) => ({ value: String(mm), label: en.system.width(mm) })) })) : settingKey === 'requireMobileWithoutTin' ? (_jsx(SearchSelect, { value: draft, disabled: disabled, onChange: setDraft, options: [
                        { value: 'false', label: en.common.no },
                        { value: 'true', label: en.common.yes },
                    ] })) : (_jsx("input", { className: "field-input", value: draft, disabled: disabled, onChange: (event) => setDraft(event.target.value) })) }), !disabled && (_jsxs("div", { className: "flex items-end gap-2", children: [_jsx(Field, { label: en.system.reason, hint: en.system.reasonHint, className: "flex-1", children: _jsx("input", { className: "field-input", value: reason, disabled: !changed, onChange: (event) => setReason(event.target.value) }) }), _jsx(Button, { className: "mb-[22px]", disabled: !changed || update.isPending, icon: _jsx(Save, { className: "h-4 w-4" }), onClick: () => void save(), children: update.isPending ? en.common.saving : en.system.saveSetting })] }))] }));
}
//# sourceMappingURL=SystemSettingsPage.js.map