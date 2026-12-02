import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, KeyRound, Loader2, Lock, Mail, Send } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ApiClientError, forgotPasswordSchema, resetPasswordWithCodeSchema, } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError, AuthField, AuthLayout, PasswordInput } from './AuthLayout.js';
import { OtpInput } from './OtpInput.js';
import { useToast } from '../../components/ui/feedback.js';
const resetFormSchema = resetPasswordWithCodeSchema
    .omit({ email: true })
    .extend({ confirmPassword: z.string() })
    .refine((values) => values.password === values.confirmPassword, {
    message: en.auth.passwordsDiffer,
    path: ['confirmPassword'],
});
const t = en.auth.forgot;
/** Forgot password: email → emailed code + new password → done. */
export function ForgotPasswordPage() {
    const [email, setEmail] = useState(null);
    const navigate = useNavigate();
    const toast = useToast();
    if (email)
        return (_jsx(ResetStep, { email: email, onDone: () => {
                toast.success(t.done);
                navigate('/login', { replace: true });
            }, onBack: () => setEmail(null) }));
    return _jsx(EmailStep, { onSent: setEmail });
}
function BackToLogin() {
    return (_jsx("p", { className: "mt-4 text-center", children: _jsxs(Link, { to: "/login", className: "inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900", children: [_jsx(ArrowLeft, { className: "h-4 w-4", "aria-hidden": true }), " ", en.auth.backToLogin] }) }));
}
function EmailStep({ onSent }) {
    const toast = useToast();
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: zodResolver(forgotPasswordSchema),
        defaultValues: { email: '' },
    });
    const { errors, isSubmitting } = form.formState;
    const onSubmit = form.handleSubmit(async (raw) => {
        setError(null);
        const { email } = forgotPasswordSchema.parse(raw);
        try {
            await api.post('/api/v1/auth/password/forgot', { email });
            toast.success(t.codeSent);
            onSent(email);
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : t.failed);
        }
    });
    return (_jsxs(AuthLayout, { title: t.title, subtitle: t.subtitle, children: [_jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "mt-6 space-y-4", children: [_jsx(AuthField, { id: "resetEmail", label: t.email, icon: _jsx(Mail, { className: "h-4 w-4 text-slate-500", "aria-hidden": true }), error: errors.email?.message, children: _jsx("input", { id: "resetEmail", type: "email", autoComplete: "email", autoFocus: true, className: "field-input h-11 text-base", "aria-invalid": Boolean(errors.email), ...form.register('email') }) }), error && _jsx(AuthError, { children: error }), _jsx(Button, { type: "submit", size: "lg", disabled: isSubmitting, className: "h-12 w-full rounded-xl text-base shadow-lg shadow-brand-600/30", icon: isSubmitting ? (_jsx(Loader2, { className: "h-5 w-5 animate-spin" })) : (_jsx(Send, { className: "h-5 w-5" })), children: isSubmitting ? t.sending : t.send })] }), _jsx(BackToLogin, {})] }));
}
function ResetStep({ email, onDone, onBack, }) {
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: zodResolver(resetFormSchema),
        defaultValues: { code: '', password: '', confirmPassword: '' },
    });
    const { errors, isSubmitting } = form.formState;
    const onSubmit = form.handleSubmit(async (raw) => {
        setError(null);
        const { code, password } = resetFormSchema.parse(raw);
        try {
            await api.post('/api/v1/auth/password/reset', { email, code, password });
            onDone();
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : t.failed);
        }
    });
    return (_jsxs(AuthLayout, { title: t.codeTitle, subtitle: t.codeSubtitle(email), children: [_jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "mt-6 space-y-4", children: [_jsx(AuthField, { id: "resetCode", label: t.code, icon: _jsx(KeyRound, { className: "h-4 w-4 text-slate-500", "aria-hidden": true }), error: errors.code?.message, children: _jsx(Controller, { control: form.control, name: "code", render: ({ field }) => (_jsx(OtpInput, { value: field.value, onChange: field.onChange, invalid: Boolean(errors.code), autoFocus: true })) }) }), _jsx(AuthField, { id: "resetPassword", label: t.newPassword, icon: _jsx(Lock, { className: "h-4 w-4 text-slate-500", "aria-hidden": true }), error: errors.password?.message, hint: en.auth.passwordHint, children: _jsx(PasswordInput, { id: "resetPassword", autoComplete: "new-password", "aria-invalid": Boolean(errors.password), ...form.register('password') }) }), _jsx(AuthField, { id: "resetConfirm", label: en.auth.confirmPassword, icon: _jsx(Lock, { className: "h-4 w-4 text-slate-500", "aria-hidden": true }), error: errors.confirmPassword?.message, children: _jsx(PasswordInput, { id: "resetConfirm", autoComplete: "new-password", "aria-invalid": Boolean(errors.confirmPassword), ...form.register('confirmPassword') }) }), error && _jsx(AuthError, { children: error }), _jsx(Button, { type: "submit", size: "lg", disabled: isSubmitting, className: "h-12 w-full rounded-xl text-base shadow-lg shadow-brand-600/30", icon: isSubmitting ? (_jsx(Loader2, { className: "h-5 w-5 animate-spin" })) : (_jsx(KeyRound, { className: "h-5 w-5" })), children: isSubmitting ? t.resetting : t.reset }), _jsx("button", { type: "button", onClick: onBack, className: "w-full text-center text-sm font-semibold text-brand-600 hover:text-brand-700", children: t.otherEmail })] }), _jsx(BackToLogin, {})] }));
}
//# sourceMappingURL=ForgotPasswordPage.js.map