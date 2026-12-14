import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { AlertTriangle, Wrench } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, PERMISSIONS, ADMIN_ROLE_NAME, tinSchema } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useServiceStatus, useTinReset } from './api.js';
const t = en.serviceMode;
/** Settings › Service mode (CMSR-21): the only place the company TIN can change. Admin only, and only when the server enables it. */
export function ServiceModePage() {
    const { user } = useAuth();
    const status = useServiceStatus();
    const reset = useTinReset();
    const confirm = useConfirm();
    const toast = useToast();
    const [newTin, setNewTin] = useState('');
    const [confirmText, setConfirmText] = useState('');
    const [error, setError] = useState(null);
    const isAdmin = user?.roleName === ADMIN_ROLE_NAME;
    const tinError = newTin && !tinSchema.safeParse(newTin).success ? t.tinInvalid : undefined;
    const typedOk = status.data?.confirmText != null && confirmText === status.data.confirmText;
    const canSubmit = typedOk && tinSchema.safeParse(newTin).success && !reset.isPending;
    const submit = async (event) => {
        event.preventDefault();
        if (!status.data?.currentTin || !canSubmit)
            return;
        setError(null);
        const ok = await confirm({
            title: t.finalTitle,
            message: t.finalMessage(status.data.currentTin, newTin),
            confirmLabel: t.finalConfirm,
        });
        if (!ok)
            return;
        try {
            const result = await reset.mutateAsync({ newTin, confirmText });
            toast.success(t.done(result.newTin, result.backupFile));
            setNewTin('');
            setConfirmText('');
            await status.refetch();
        }
        catch (caught) {
            setError(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
        }
    };
    return (_jsx(Can, { permission: [PERMISSIONS.SETTINGS_MANAGE], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Wrench, { className: "h-8 w-8" }), title: t.title, description: t.intro }), status.isLoading && _jsx(LoadingState, {}), status.isError && _jsx(ErrorState, { onRetry: () => void status.refetch() }), status.data && !isAdmin && _jsx(ErrorState, { message: t.adminOnly }), status.data && isAdmin && !status.data.enabled && (_jsx(Card, { className: "p-5 text-sm text-slate-600", children: t.disabled })), status.data?.enabled && isAdmin && (_jsxs(Card, { className: "space-y-5 border-red-200 p-5", children: [_jsxs("div", { className: "flex gap-3", children: [_jsx("span", { className: "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600", children: _jsx(AlertTriangle, { className: "h-4 w-4", "aria-hidden": true }) }), _jsxs("div", { children: [_jsx("h2", { className: "font-semibold text-red-700", children: t.dangerTitle }), _jsx("ul", { className: "mt-1 list-disc space-y-1 pl-5 text-sm text-slate-600", children: t.consequences.map((line) => (_jsx("li", { children: line }, line))) })] })] }), _jsxs("form", { onSubmit: (event) => void submit(event), className: "max-w-md space-y-4", children: [_jsxs("p", { className: "text-sm text-slate-600", children: [t.currentTin, " ", _jsx("span", { className: "font-mono font-semibold", children: status.data.currentTin })] }), _jsx(Field, { label: t.newTin, required: true, error: tinError, children: _jsx("input", { className: "field-input font-mono", inputMode: "numeric", maxLength: 9, value: newTin, onChange: (e) => setNewTin(e.target.value.trim()) }) }), _jsx(Field, { label: t.typeToConfirm(status.data.confirmText ?? ''), required: true, children: _jsx("input", { className: "field-input font-mono", autoComplete: "off", value: confirmText, onChange: (e) => setConfirmText(e.target.value) }) }), error && _jsx(ErrorState, { message: error }), _jsx(Button, { type: "submit", variant: "dangerSolid", disabled: !canSubmit, children: reset.isPending ? t.working : t.submit })] })] }))] }) }));
}
//# sourceMappingURL=ServiceModePage.js.map