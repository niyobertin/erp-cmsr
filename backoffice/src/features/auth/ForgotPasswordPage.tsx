import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, KeyRound, Loader2, Lock, Mail, Send } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import {
  ApiClientError,
  forgotPasswordSchema,
  resetPasswordWithCodeSchema,
  type ForgotPasswordInput,
} from '@cmsr/shared';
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
type ResetValues = z.input<typeof resetFormSchema>;

const t = en.auth.forgot;

/** Forgot password: email → emailed code + new password → done. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState<string | null>(null);
  const navigate = useNavigate();
  const toast = useToast();

  if (email)
    return (
      <ResetStep
        email={email}
        onDone={() => {
          toast.success(t.done);
          navigate('/login', { replace: true });
        }}
        onBack={() => setEmail(null)}
      />
    );
  return <EmailStep onSent={setEmail} />;
}

function BackToLogin() {
  return (
    <p className="mt-4 text-center">
      <Link
        to="/login"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> {en.auth.backToLogin}
      </Link>
    </p>
  );
}

function EmailStep({ onSent }: { onSent: (email: string) => void }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ForgotPasswordInput>({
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
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : t.failed);
    }
  });

  return (
    <AuthLayout title={t.title} subtitle={t.subtitle}>
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <AuthField
          id="resetEmail"
          label={t.email}
          icon={<Mail className="h-4 w-4 text-slate-500" aria-hidden />}
          error={errors.email?.message}
        >
          <input
            id="resetEmail"
            type="email"
            autoComplete="email"
            autoFocus
            className="field-input h-11 text-base"
            aria-invalid={Boolean(errors.email)}
            {...form.register('email')}
          />
        </AuthField>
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
              <Send className="h-5 w-5" />
            )
          }
        >
          {isSubmitting ? t.sending : t.send}
        </Button>
      </form>
      <BackToLogin />
    </AuthLayout>
  );
}

function ResetStep({
  email,
  onDone,
  onBack,
}: {
  email: string;
  onDone: () => void;
  onBack: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ResetValues>({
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
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : t.failed);
    }
  });

  return (
    <AuthLayout title={t.codeTitle} subtitle={t.codeSubtitle(email)}>
      <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
        <AuthField
          id="resetCode"
          label={t.code}
          icon={<KeyRound className="h-4 w-4 text-slate-500" aria-hidden />}
          error={errors.code?.message}
        >
          <Controller
            control={form.control}
            name="code"
            render={({ field }) => (
              <OtpInput
                value={field.value}
                onChange={field.onChange}
                invalid={Boolean(errors.code)}
                autoFocus
              />
            )}
          />
        </AuthField>
        <AuthField
          id="resetPassword"
          label={t.newPassword}
          icon={<Lock className="h-4 w-4 text-slate-500" aria-hidden />}
          error={errors.password?.message}
          hint={en.auth.passwordHint}
        >
          <PasswordInput
            id="resetPassword"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.password)}
            {...form.register('password')}
          />
        </AuthField>
        <AuthField
          id="resetConfirm"
          label={en.auth.confirmPassword}
          icon={<Lock className="h-4 w-4 text-slate-500" aria-hidden />}
          error={errors.confirmPassword?.message}
        >
          <PasswordInput
            id="resetConfirm"
            autoComplete="new-password"
            aria-invalid={Boolean(errors.confirmPassword)}
            {...form.register('confirmPassword')}
          />
        </AuthField>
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
              <KeyRound className="h-5 w-5" />
            )
          }
        >
          {isSubmitting ? t.resetting : t.reset}
        </Button>
        <button
          type="button"
          onClick={onBack}
          className="w-full text-center text-sm font-semibold text-brand-600 hover:text-brand-700"
        >
          {t.otherEmail}
        </button>
      </form>
      <BackToLogin />
    </AuthLayout>
  );
}
