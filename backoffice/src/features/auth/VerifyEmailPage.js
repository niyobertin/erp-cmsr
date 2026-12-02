import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { ArrowLeft, Loader2, MailCheck, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ApiClientError } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError, AuthLayout } from './AuthLayout.js';
import { OtpInput } from './OtpInput.js';
import { useAuth } from './useAuth.js';
import { useToast } from '../../components/ui/feedback.js';
export function VerifyEmailPage() {
    const state = useLocation().state;
    if (!state?.challengeToken)
        return _jsx(Navigate, { to: "/login", replace: true });
    return _jsx(VerifyEmailForm, { initial: state });
}
function VerifyEmailForm({ initial }) {
    const { verifyEmail } = useAuth();
    const t = en.auth.verify;
    const [code, setCode] = useState('');
    const [error, setError] = useState(null);
    const toast = useToast();
    const [submitting, setSubmitting] = useState(false);
    const [resending, setResending] = useState(false);
    const [wait, setWait] = useState(initial.resendAfter);
    useEffect(() => {
        if (wait <= 0)
            return;
        const timer = setTimeout(() => setWait((seconds) => seconds - 1), 1000);
        return () => clearTimeout(timer);
    }, [wait]);
    const submit = async (value) => {
        if (value.length !== 6 || submitting)
            return;
        setError(null);
        setSubmitting(true);
        try {
            // On success the session starts and the app moves on (to "create your organisation").
            await verifyEmail({
                challengeToken: initial.challengeToken,
                code: value,
                rememberMe: initial.rememberMe,
            });
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : t.failed);
            setCode('');
            setSubmitting(false);
        }
    };
    const onChange = (value) => {
        setCode(value);
        if (value.length === 6)
            void submit(value);
    };
    const resend = async () => {
        setError(null);
        setResending(true);
        try {
            const response = await api.post('/api/v1/auth/verify-email/resend', {
                challengeToken: initial.challengeToken,
            });
            setWait(response.resendAfter);
            setCode('');
            toast.success(t.resent);
        }
        catch (caught) {
            if (caught instanceof ApiClientError) {
                const retryAfter = caught.details?.retryAfter;
                if (retryAfter)
                    setWait(retryAfter);
                setError(caught.message);
            }
            else
                setError(t.failed);
        }
        finally {
            setResending(false);
        }
    };
    return (_jsxs(AuthLayout, { title: t.title, subtitle: t.subtitle(initial.email), children: [_jsx("div", { className: "mx-auto mt-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600", children: _jsx(MailCheck, { className: "h-6 w-6", "aria-hidden": true }) }), _jsxs("form", { className: "mt-5 space-y-4", noValidate: true, onSubmit: (event) => {
                    event.preventDefault();
                    void submit(code);
                }, children: [_jsx(OtpInput, { value: code, onChange: onChange, invalid: Boolean(error), autoFocus: true, disabled: submitting }), _jsx("p", { className: "text-center text-xs text-slate-500", children: t.expires }), error && _jsx(AuthError, { children: error }), _jsx(Button, { type: "submit", size: "lg", disabled: submitting || code.length !== 6, className: "h-12 w-full rounded-xl text-base shadow-lg shadow-brand-600/30", icon: submitting ? (_jsx(Loader2, { className: "h-5 w-5 animate-spin" })) : (_jsx(ShieldCheck, { className: "h-5 w-5" })), children: submitting ? t.submitting : t.submit })] }), _jsxs("p", { className: "mt-4 text-center text-sm text-slate-600", children: [t.noEmail, ' ', _jsx("button", { type: "button", onClick: () => void resend(), disabled: wait > 0 || resending, className: "font-semibold text-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:text-slate-400", children: wait > 0 ? t.resendIn(wait) : t.resend })] }), _jsx("p", { className: "mt-3 text-center", children: _jsxs(Link, { to: "/login", className: "inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900", children: [_jsx(ArrowLeft, { className: "h-4 w-4", "aria-hidden": true }), " ", en.auth.backToLogin] }) })] }));
}
//# sourceMappingURL=VerifyEmailPage.js.map