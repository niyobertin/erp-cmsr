import { KeyRound, Loader2, LogOut } from 'lucide-react';
import { useState } from 'react';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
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

type FormValues = { currentPassword: string; newPassword: string; confirm: string };

/** The shared schema plus the "repeat" field, which only the screen needs. */
const resolver: Resolver<FormValues> = (values) => {
  const errors: FieldErrors<FormValues> = {};
  const result = changePasswordSchema.safeParse(values);
  if (!result.success)
    for (const issue of result.error.issues) {
      const key = issue.path[0] as keyof FormValues;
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
  const [error, setError] = useState<string | null>(null);
  const form = useForm<FormValues>({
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
    } catch (caught) {
      const fieldErrors =
        caught instanceof ApiClientError
          ? (caught.details as { fieldErrors?: Record<string, string[]> } | undefined)?.fieldErrors
          : undefined;
      if (fieldErrors?.currentPassword?.[0])
        return form.setError('currentPassword', { message: fieldErrors.currentPassword[0] });
      setError(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  });

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4 py-2 sm:px-8">
        <Logo tone="dark" />
        <Button variant="ghost" icon={<LogOut className="h-4 w-4" />} onClick={() => void logout()}>
          {t.signOut}
        </Button>
      </header>
      <main className="mx-auto w-full max-w-md px-4 py-10">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/30">
            <KeyRound className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold text-brand-700">
              {user?.fullName ?? user?.username}
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{t.title}</h1>
            <p className="mt-1 text-sm text-slate-600">{t.subtitle}</p>
          </div>
        </div>
        <form
          onSubmit={onSubmit}
          noValidate
          className="mt-6 space-y-4 rounded-3xl border border-slate-200/70 bg-white px-6 py-5 shadow-pop"
        >
          <Field label={t.current} required error={errors.currentPassword?.message}>
            <input
              className="field-input"
              type="password"
              autoComplete="current-password"
              autoFocus
              {...form.register('currentPassword')}
            />
          </Field>
          <Field
            label={t.next}
            required
            error={errors.newPassword?.message}
            hint={en.users.fields.passwordHint}
          >
            <input
              className="field-input"
              type="password"
              autoComplete="new-password"
              {...form.register('newPassword')}
            />
          </Field>
          <Field label={t.confirm} required error={errors.confirm?.message}>
            <input
              className="field-input"
              type="password"
              autoComplete="new-password"
              {...form.register('confirm')}
            />
          </Field>
          {error && <AuthError>{error}</AuthError>}
          <Button
            type="submit"
            size="lg"
            disabled={isSubmitting}
            className="w-full rounded-xl"
            icon={isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" /> : undefined}
          >
            {isSubmitting ? t.submitting : t.submit}
          </Button>
        </form>
      </main>
    </div>
  );
}
