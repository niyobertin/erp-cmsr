import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, GitBranch, Loader2, LogOut, Rocket } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiClientError, createOrganisationSchema, } from '@cmsr/shared';
import { Logo } from '../../components/shell/Logo.js';
import { Button } from '../../components/ui/Button.js';
import { Field } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError } from '../auth/AuthLayout.js';
import { useAuth } from '../auth/useAuth.js';
import { useToast } from '../../components/ui/feedback.js';
/** Shown to a newly signed-up user (no role, no branch) until they create their organisation. */
export function CreateOrganisationPage() {
    const { user, logout, applyAccessToken, setActiveBranchId } = useAuth();
    const toast = useToast();
    const t = en.auth.organisation;
    const f = en.org.fields;
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: zodResolver(createOrganisationSchema),
        defaultValues: {
            tin: '',
            legalName: '',
            tradeName: '',
            addressLine1: '',
            addressLine2: '',
            addressLine3: '',
            phone: '',
            email: '',
            vatRegistered: true,
            currency: 'RWF',
            branchName: t.branchDefault,
        },
    });
    const { errors, isSubmitting } = form.formState;
    const onSubmit = form.handleSubmit(async (raw) => {
        setError(null);
        try {
            const result = await api.post('/api/v1/auth/organisation', createOrganisationSchema.parse(raw));
            setActiveBranchId(result.branch.id);
            await applyAccessToken(result.accessToken);
            toast.success(t.created(result.company.tradeName));
        }
        catch (caught) {
            if (caught instanceof ApiClientError && caught.code === 'COMPANY_TIN_TAKEN') {
                form.setError('tin', { message: caught.message });
                return;
            }
            setError(caught instanceof ApiClientError ? caught.message : t.failed);
        }
    });
    return (_jsxs("div", { className: "flex min-h-screen flex-col bg-canvas", children: [_jsxs("header", { className: "flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-2 sm:px-8", children: [_jsx(Logo, { tone: "dark" }), _jsx(Button, { variant: "ghost", icon: _jsx(LogOut, { className: "h-4 w-4" }), onClick: () => void logout(), children: t.signOut })] }), _jsxs("main", { className: "mx-auto w-full max-w-5xl px-4 py-4 sm:px-6", children: [_jsxs("div", { className: "flex items-start gap-4", children: [_jsx("span", { className: "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/30", children: _jsx(Rocket, { className: "h-6 w-6", "aria-hidden": true }) }), _jsxs("div", { children: [_jsx("p", { className: "text-sm font-semibold text-brand-700", children: t.greeting(user?.fullName ?? user?.username ?? '') }), _jsx("h1", { className: "text-2xl font-extrabold tracking-tight text-slate-900", children: t.title }), _jsx("p", { className: "mt-1 max-w-2xl text-sm text-slate-600", children: t.subtitle })] })] }), _jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "mt-4 grid gap-x-8 gap-y-4 rounded-3xl border border-slate-200/70 bg-white px-6 py-5 shadow-pop lg:grid-cols-2", children: [_jsxs("section", { className: "space-y-4", children: [_jsxs("h2", { className: "flex items-center gap-2 text-base font-bold text-slate-900", children: [_jsx(Building2, { className: "h-5 w-5 text-brand-600", "aria-hidden": true }), " ", t.company] }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: f.tin, required: true, error: errors.tin?.message, hint: f.tinHint, children: _jsx("input", { className: "field-input font-mono", inputMode: "numeric", maxLength: 9, autoFocus: true, ...form.register('tin') }) }), _jsx(Field, { label: f.currency, error: errors.currency?.message, children: _jsx("input", { className: "field-input uppercase", maxLength: 3, ...form.register('currency') }) }), _jsx(Field, { label: f.legalName, required: true, error: errors.legalName?.message, children: _jsx("input", { className: "field-input", ...form.register('legalName') }) }), _jsx(Field, { label: f.tradeName, required: true, error: errors.tradeName?.message, children: _jsx("input", { className: "field-input", ...form.register('tradeName') }) })] }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: f.phone, error: errors.phone?.message, children: _jsx("input", { className: "field-input", type: "tel", ...form.register('phone') }) }), _jsx(Field, { label: f.email, error: errors.email?.message, children: _jsx("input", { className: "field-input", type: "email", ...form.register('email') }) })] }), _jsxs("label", { className: "flex items-center gap-3 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", ...form.register('vatRegistered') }), f.vatRegistered] })] }), _jsxs("div", { className: "space-y-4", children: [_jsxs("fieldset", { className: "space-y-2 rounded-xl border border-slate-200 px-4 pb-3 pt-2", children: [_jsx("legend", { className: "px-1 text-sm font-semibold text-slate-800", children: f.address }), _jsx("p", { className: "text-xs text-slate-500", children: f.addressHint }), [1, 2, 3].map((n) => {
                                                const name = `addressLine${n}`;
                                                return (_jsx(Field, { label: f.addressLine(n), required: n === 1, error: errors[name]?.message, children: _jsx("input", { className: "field-input", ...form.register(name) }) }, n));
                                            })] }), _jsxs("section", { className: "space-y-3", children: [_jsxs("h2", { className: "flex items-center gap-2 text-base font-bold text-slate-900", children: [_jsx(GitBranch, { className: "h-5 w-5 text-brand-600", "aria-hidden": true }), " ", t.branch] }), _jsx(Field, { label: t.branchName, required: true, error: errors.branchName?.message, hint: t.branchHint, children: _jsx("input", { className: "field-input", ...form.register('branchName') }) })] })] }), error && (_jsx("div", { className: "lg:col-span-2", children: _jsx(AuthError, { children: error }) })), _jsx("div", { className: "flex justify-end border-t border-slate-100 pt-4 lg:col-span-2", children: _jsx(Button, { type: "submit", size: "lg", disabled: isSubmitting, className: "w-full rounded-xl shadow-lg shadow-brand-600/30 sm:w-auto", icon: isSubmitting ? (_jsx(Loader2, { className: "h-5 w-5 animate-spin" })) : (_jsx(Rocket, { className: "h-5 w-5" })), children: isSubmitting ? t.submitting : t.submit }) })] })] })] }));
}
//# sourceMappingURL=CreateOrganisationPage.js.map