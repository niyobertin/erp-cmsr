import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { KeyRound, Loader2, LogOut } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { ApiClientError, changePasswordSchema } from '@cmsr/shared';
import { Logo } from '../../components/shell/Logo.js';
import { Button } from '../../components/ui/Button.js';
import { Field } from '../../components/ui/Field.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError } from './AuthLayout.js';
import { useAuth } from './useAuth.js';
/** The shared schema plus the "repeat" field, which only the screen needs. */
const resolver = (values) => {
    const errors = {};
    const result = changePasswordSchema.safeParse(values);
    if (!result.success)
        for (const issue of result.error.issues) {
            const key = issue.path[0];
            errors[key] ??= { type: issue.code, message: issue.message };
        }
    if (!errors.newPassword && values.confirm !== values.newPassword)
        errors.confirm = { type: 'validate', message: en.auth.changePassword.mismatch };
    return Object.keys(errors).length ? { values: {}, errors } : { values, errors: {} };
};
/** Shown after an administrator reset the password (mustChangePassword) until a new one is saved. */
export function ChangePasswordPage() {
    const { user, logout } = useAuth();
    const queryClient = useQueryClient();
    const toast = useToast();
    const t = en.auth.changePassword;
    const [error, setError] = useState(null);
    const form = useForm({
        resolver,
        defaultValues: { currentPassword: '', newPassword: '', confirm: '' },
    });
    const { errors, isSubmitting } = form.formState;
    const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
        setError(null);
        try {
            await api.post('/api/v1/auth/password/change', { currentPassword, newPassword });
            await queryClient.invalidateQueries({ queryKey: ['me'] });
            toast.success(t.done);
        }
        catch (caught) {
            const fieldErrors = caught instanceof ApiClientError
                ? caught.details?.fieldErrors
                : undefined;
            if (fieldErrors?.currentPassword?.[0])
                return form.setError('currentPassword', { message: fieldErrors.currentPassword[0] });
            setError(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    });
    return (_jsxs("div", { className: "flex min-h-screen flex-col bg-canvas", children: [_jsxs("header", { className: "flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-2 sm:px-8", children: [_jsx(Logo, { tone: "dark" }), _jsx(Button, { variant: "ghost", icon: _jsx(LogOut, { className: "h-4 w-4" }), onClick: () => void logout(), children: t.signOut })] }), _jsxs("main", { className: "mx-auto w-full max-w-md px-4 py-10", children: [_jsxs("div", { className: "flex items-start gap-4", children: [_jsx("span", { className: "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/30", children: _jsx(KeyRound, { className: "h-6 w-6", "aria-hidden": true }) }), _jsxs("div", { children: [_jsx("p", { className: "text-sm font-semibold text-brand-700", children: user?.fullName ?? user?.username }), _jsx("h1", { className: "text-2xl font-extrabold tracking-tight text-slate-900", children: t.title }), _jsx("p", { className: "mt-1 text-sm text-slate-600", children: t.subtitle })] })] }), _jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "mt-6 space-y-4 rounded-3xl border border-slate-200/70 bg-white px-6 py-5 shadow-pop", children: [_jsx(Field, { label: t.current, required: true, error: errors.currentPassword?.message, children: _jsx("input", { className: "field-input", type: "password", autoComplete: "current-password", autoFocus: true, ...form.register('currentPassword') }) }), _jsx(Field, { label: t.next, required: true, error: errors.newPassword?.message, hint: en.users.fields.passwordHint, children: _jsx("input", { className: "field-input", type: "password", autoComplete: "new-password", ...form.register('newPassword') }) }), _jsx(Field, { label: t.confirm, required: true, error: errors.confirm?.message, children: _jsx("input", { className: "field-input", type: "password", autoComplete: "new-password", ...form.register('confirm') }) }), error && _jsx(AuthError, { children: error }), _jsx(Button, { type: "submit", size: "lg", disabled: isSubmitting, className: "w-full rounded-xl", icon: isSubmitting ? _jsx(Loader2, { className: "h-5 w-5 animate-spin" }) : undefined, children: isSubmitting ? t.submitting : t.submit })] })] })] }));
}
//# sourceMappingURL=ChangePasswordPage.js.map