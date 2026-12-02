import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { zodResolver } from '@hookform/resolvers/zod';
import { AtSign, Loader2, Lock, Mail, User, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ApiClientError, signupSchema } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError, AuthField, AuthLayout, PasswordInput } from './AuthLayout.js';
/** The shared sign-up schema plus a confirmation field that never leaves the browser. */
const formSchema = signupSchema
    .extend({ confirmPassword: z.string() })
    .refine((values) => values.password === values.confirmPassword, {
    message: en.auth.passwordsDiffer,
    path: ['confirmPassword'],
});
const FIELD_OF_ERROR = {
    USERNAME_TAKEN: 'username',
    EMAIL_TAKEN: 'email',
};
export function SignupPage() {
    const navigate = useNavigate();
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: zodResolver(formSchema),
        defaultValues: { fullName: '', email: '', username: '', password: '', confirmPassword: '' },
    });
    const { errors, isSubmitting } = form.formState;
    const t = en.auth.signup;
    const onSubmit = form.handleSubmit(async (raw) => {
        setError(null);
        const { confirmPassword: _confirm, ...values } = formSchema.parse(raw);
        try {
            const response = await api.post('/api/v1/auth/signup', values);
            const state = { ...response, rememberMe: true };
            navigate('/verify-email', { state, replace: true });
        }
        catch (caught) {
            if (caught instanceof ApiClientError && FIELD_OF_ERROR[caught.code]) {
                form.setError(FIELD_OF_ERROR[caught.code], { message: caught.message });
                return;
            }
            setError(caught instanceof ApiClientError ? caught.message : t.failed);
        }
    });
    const icon = (Icon) => _jsx(Icon, { className: "h-4 w-4 text-slate-500", "aria-hidden": true });
    return (_jsxs(AuthLayout, { title: t.title, subtitle: t.subtitle, children: [_jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "mt-6 space-y-4", children: [_jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(AuthField, { id: "fullName", label: t.fullName, icon: icon(User), error: errors.fullName?.message, children: _jsx("input", { id: "fullName", autoComplete: "name", autoFocus: true, className: "field-input h-11 text-base", "aria-invalid": Boolean(errors.fullName), ...form.register('fullName') }) }), _jsx(AuthField, { id: "signupUsername", label: t.username, icon: icon(AtSign), error: errors.username?.message, children: _jsx("input", { id: "signupUsername", autoComplete: "username", autoCapitalize: "none", className: "field-input h-11 text-base", "aria-invalid": Boolean(errors.username), ...form.register('username') }) })] }), !errors.username && !errors.fullName && (_jsx("p", { className: "-mt-2 text-xs text-slate-500", children: t.usernameHint })), _jsx(AuthField, { id: "email", label: t.email, icon: icon(Mail), error: errors.email?.message, hint: t.emailHint, children: _jsx("input", { id: "email", type: "email", autoComplete: "email", className: "field-input h-11 text-base", "aria-invalid": Boolean(errors.email), ...form.register('email') }) }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(AuthField, { id: "signupPassword", label: t.password, icon: icon(Lock), error: errors.password?.message, children: _jsx(PasswordInput, { id: "signupPassword", autoComplete: "new-password", "aria-invalid": Boolean(errors.password), ...form.register('password') }) }), _jsx(AuthField, { id: "confirmPassword", label: en.auth.confirmPassword, icon: icon(Lock), error: errors.confirmPassword?.message, children: _jsx(PasswordInput, { id: "confirmPassword", autoComplete: "new-password", "aria-invalid": Boolean(errors.confirmPassword), ...form.register('confirmPassword') }) })] }), !errors.password && _jsx("p", { className: "-mt-2 text-xs text-slate-500", children: en.auth.passwordHint }), error && _jsx(AuthError, { children: error }), _jsx(Button, { type: "submit", size: "lg", disabled: isSubmitting, className: "h-12 w-full rounded-xl text-base shadow-lg shadow-brand-600/30", icon: isSubmitting ? (_jsx(Loader2, { className: "h-5 w-5 animate-spin" })) : (_jsx(UserPlus, { className: "h-5 w-5" })), children: isSubmitting ? t.submitting : t.submit })] }), _jsxs("p", { className: "mt-5 text-center text-sm text-slate-600", children: [t.haveAccount, ' ', _jsx(Link, { to: "/login", className: "font-semibold text-brand-600 hover:text-brand-700", children: t.signIn })] })] }));
}
//# sourceMappingURL=SignupPage.js.map