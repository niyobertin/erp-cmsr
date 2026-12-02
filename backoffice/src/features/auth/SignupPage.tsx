import { zodResolver } from '@hookform/resolvers/zod';
import { AtSign, Loader2, Lock, Mail, User, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ApiClientError, signupSchema, type VerificationRequiredResponse } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError, AuthField, AuthLayout, PasswordInput } from './AuthLayout.js';
import type { VerifyState } from './VerifyEmailPage.js';

/** The shared sign-up schema plus a confirmation field that never leaves the browser. */
const formSchema = signupSchema
  .extend({ confirmPassword: z.string() })
  .refine((values) => values.password === values.confirmPassword, {
    message: en.auth.passwordsDiffer,
    path: ['confirmPassword'],
  });
type FormValues = z.input<typeof formSchema>;

const FIELD_OF_ERROR: Record<string, 'username' | 'email'> = {
  USERNAME_TAKEN: 'username',
  EMAIL_TAKEN: 'email',
};

export function SignupPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { fullName: '', email: '', username: '', password: '', confirmPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const t = en.auth.signup;

  const onSubmit = form.handleSubmit(async (raw) => {
    setError(null);
    const { confirmPassword: _confirm, ...values } = formSchema.parse(raw);
    try {
      const response = await api.post<VerificationRequiredResponse>('/api/v1/auth/signup', values);
      const state: VerifyState = { ...response, rememberMe: true };
      navigate('/verify-email', { state, replace: true });
    } catch (caught) {
      if (caught instanceof ApiClientError && FIELD_OF_ERROR[caught.code]) {
        form.setError(FIELD_OF_ERROR[caught.code]!, { message: caught.message });
        return;
      }
      setError(caught instanceof ApiClientError ? caught.message : t.failed);
    }
  });

  const icon = (Icon: typeof User) => <Icon className="h-4 w-4 text-slate-500" aria-hidden />;

  return (
    <AuthLayout title={t.title} subtitle={t.subtitle}>
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <AuthField
            id="fullName"
            label={t.fullName}
            icon={icon(User)}
            error={errors.fullName?.message}
          >
            <input
              id="fullName"
              autoComplete="name"
              autoFocus
              className="field-input h-11 text-base"
              aria-invalid={Boolean(errors.fullName)}
              {...form.register('fullName')}
            />
          </AuthField>

          <AuthField
            id="signupUsername"
            label={t.username}
            icon={icon(AtSign)}
            error={errors.username?.message}
          >
            <input
              id="signupUsername"
              autoComplete="username"
              autoCapitalize="none"
              className="field-input h-11 text-base"
              aria-invalid={Boolean(errors.username)}
              {...form.register('username')}
            />
          </AuthField>
        </div>
        {!errors.username && !errors.fullName && (
          <p className="-mt-2 text-xs text-slate-500">{t.usernameHint}</p>
        )}

        <AuthField
          id="email"
          label={t.email}
          icon={icon(Mail)}
          error={errors.email?.message}
          hint={t.emailHint}
        >
          <input
            id="email"
            type="email"
            autoComplete="email"
            className="field-input h-11 text-base"
            aria-invalid={Boolean(errors.email)}
            {...form.register('email')}
          />
        </AuthField>

        <div className="grid gap-4 sm:grid-cols-2">
          <AuthField
            id="signupPassword"
            label={t.password}
            icon={icon(Lock)}
            error={errors.password?.message}
          >
            <PasswordInput
              id="signupPassword"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.password)}
              {...form.register('password')}
            />
          </AuthField>
          <AuthField
            id="confirmPassword"
            label={en.auth.confirmPassword}
            icon={icon(Lock)}
            error={errors.confirmPassword?.message}
          >
            <PasswordInput
              id="confirmPassword"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.confirmPassword)}
              {...form.register('confirmPassword')}
            />
          </AuthField>
        </div>
        {!errors.password && <p className="-mt-2 text-xs text-slate-500">{en.auth.passwordHint}</p>}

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
              <UserPlus className="h-5 w-5" />
            )
          }
        >
          {isSubmitting ? t.submitting : t.submit}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-slate-600">
        {t.haveAccount}{' '}
        <Link to="/login" className="font-semibold text-brand-600 hover:text-brand-700">
          {t.signIn}
        </Link>
      </p>
    </AuthLayout>
  );
}
