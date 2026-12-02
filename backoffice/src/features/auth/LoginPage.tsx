import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Lock, LogIn, User } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError, loginSchema, type LoginInput } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { en } from '../../i18n/en.js';
import { AuthError, AuthField, AuthLayout, PasswordInput } from './AuthLayout.js';
import type { VerifyState } from './VerifyEmailPage.js';
import { useAuth } from './useAuth.js';
import { useToast } from '../../components/ui/feedback.js';

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24Z"
      />
      <path fill="#FBBC05" d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6h-4a12 12 0 0 0 0 10.8l4-3Z" />
      <path
        fill="#EA4335"
        d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z"
      />
    </svg>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '', rememberMe: true },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const response = await login(values);
      if (response.status === 'VERIFICATION_REQUIRED') {
        const state: VerifyState = { ...response, rememberMe: values.rememberMe };
        navigate('/verify-email', { state });
      }
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : en.login.failed);
    }
  });

  return (
    <AuthLayout
      title={
        <>
          {en.login.welcome} <span aria-hidden>👋</span>
        </>
      }
      subtitle={en.login.subtitle}
    >
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <AuthField
          id="username"
          label={en.login.username}
          icon={<User className="h-4 w-4 text-slate-500" aria-hidden />}
          error={errors.username?.message}
        >
          <input
            id="username"
            autoComplete="username"
            autoFocus
            className="field-input h-11 text-base"
            aria-invalid={Boolean(errors.username)}
            {...form.register('username')}
          />
        </AuthField>

        <AuthField
          id="password"
          label={en.login.password}
          icon={<Lock className="h-4 w-4 text-slate-500" aria-hidden />}
          error={errors.password?.message}
        >
          <PasswordInput
            id="password"
            autoComplete="current-password"
            aria-invalid={Boolean(errors.password)}
            {...form.register('password')}
          />
        </AuthField>

        <div className="flex items-center justify-between gap-4">
          <label
            className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700"
            title={en.login.rememberHint}
          >
            <input
              type="checkbox"
              className="h-5 w-5 rounded border-slate-300 accent-brand-600"
              {...form.register('rememberMe')}
            />
            {en.login.remember}
          </label>
          <Link
            to="/forgot-password"
            className="text-sm font-semibold text-brand-600 hover:text-brand-700"
          >
            {en.login.forgot}
          </Link>
        </div>

        {error && <AuthError>{error}</AuthError>}

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="h-12 w-full rounded-xl text-base shadow-lg shadow-brand-600/30"
          icon={
            isSubmitting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <LogIn className="h-5 w-5" />
            )
          }
        >
          {isSubmitting ? en.login.submitting : en.login.submit}
        </Button>
      </form>

      <div className="my-5 flex items-center gap-4 text-sm text-slate-500">
        <span className="h-px flex-1 bg-slate-200" />
        {en.login.orContinue}
        <span className="h-px flex-1 bg-slate-200" />
      </div>
      <Button
        variant="secondary"
        size="lg"
        className="h-11 w-full rounded-xl"
        icon={<GoogleMark />}
        onClick={() => {
          // Placeholder kept on purpose: Google sign-in is planned but not built yet.
          setError(null);
          toast.info(en.login.comingSoon(en.login.google));
        }}
      >
        {en.login.google}
      </Button>

      <p className="mt-5 text-center text-sm text-slate-600">
        {en.login.noAccount}{' '}
        <Link to="/signup" className="font-semibold text-brand-600 hover:text-brand-700">
          {en.login.createAccount}
        </Link>
      </p>
    </AuthLayout>
  );
}
