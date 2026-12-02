import { ArrowLeft, Loader2, MailCheck, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ApiClientError, type VerificationRequiredResponse } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError, AuthLayout } from './AuthLayout.js';
import { OtpInput } from './OtpInput.js';
import { useAuth } from './useAuth.js';
import { useToast } from '../../components/ui/feedback.js';

/** Passed in the router state by the sign-up and sign-in screens. */
export type VerifyState = VerificationRequiredResponse & { rememberMe: boolean };

export function VerifyEmailPage() {
  const state = useLocation().state as VerifyState | null;
  if (!state?.challengeToken) return <Navigate to="/login" replace />;
  return <VerifyEmailForm initial={state} />;
}

function VerifyEmailForm({ initial }: { initial: VerifyState }) {
  const { verifyEmail } = useAuth();
  const t = en.auth.verify;
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [wait, setWait] = useState(initial.resendAfter);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const submit = async (value: string) => {
    if (value.length !== 6 || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      // On success the session starts and the app moves on (to "create your organisation").
      await verifyEmail({
        challengeToken: initial.challengeToken,
        code: value,
        rememberMe: initial.rememberMe,
      });
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : t.failed);
      setCode('');
      setSubmitting(false);
    }
  };

  const onChange = (value: string) => {
    setCode(value);
    if (value.length === 6) void submit(value);
  };

  const resend = async () => {
    setError(null);
    setResending(true);
    try {
      const response = await api.post<VerificationRequiredResponse>(
        '/api/v1/auth/verify-email/resend',
        {
          challengeToken: initial.challengeToken,
        },
      );
      setWait(response.resendAfter);
      setCode('');
      toast.success(t.resent);
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        const retryAfter = (caught.details as { retryAfter?: number } | undefined)?.retryAfter;
        if (retryAfter) setWait(retryAfter);
        setError(caught.message);
      } else setError(t.failed);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout title={t.title} subtitle={t.subtitle(initial.email)}>
      <div className="mx-auto mt-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
        <MailCheck className="h-6 w-6" aria-hidden />
      </div>
      <form
        className="mt-5 space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit(code);
        }}
      >
        <OtpInput
          value={code}
          onChange={onChange}
          invalid={Boolean(error)}
          autoFocus
          disabled={submitting}
        />
        <p className="text-center text-xs text-slate-500">{t.expires}</p>

        {error && <AuthError>{error}</AuthError>}

        <Button
          type="submit"
          size="lg"
          disabled={submitting || code.length !== 6}
          className="h-12 w-full rounded-xl text-base shadow-lg shadow-brand-600/30"
          icon={
            submitting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <ShieldCheck className="h-5 w-5" />
            )
          }
        >
          {submitting ? t.submitting : t.submit}
        </Button>
      </form>

      <p className="mt-4 text-center text-sm text-slate-600">
        {t.noEmail}{' '}
        <button
          type="button"
          onClick={() => void resend()}
          disabled={wait > 0 || resending}
          className="font-semibold text-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:text-slate-400"
        >
          {wait > 0 ? t.resendIn(wait) : t.resend}
        </button>
      </p>
      <p className="mt-3 text-center">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> {en.auth.backToLogin}
        </Link>
      </p>
    </AuthLayout>
  );
}
