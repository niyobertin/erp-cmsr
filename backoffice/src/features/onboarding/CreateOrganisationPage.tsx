import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, GitBranch, Loader2, LogOut, Rocket } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  ApiClientError,
  createOrganisationSchema,
  type BranchDto,
  type CompanyDto,
  type CreateOrganisationInput,
} from '@cmsr/shared';
import { Logo } from '../../components/shell/Logo.js';
import { Button } from '../../components/ui/Button.js';
import { Field } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
import { AuthError } from '../auth/AuthLayout.js';
import { useAuth } from '../auth/useAuth.js';
import { useToast } from '../../components/ui/feedback.js';

type CreateOrganisationResponse = { company: CompanyDto; branch: BranchDto; accessToken: string };

/** Shown to a newly signed-up user (no role, no branch) until they create their organisation. */
export function CreateOrganisationPage() {
  const { user, logout, applyAccessToken, setActiveBranchId } = useAuth();
  const toast = useToast();
  const t = en.auth.organisation;
  const f = en.org.fields;
  const [error, setError] = useState<string | null>(null);
  const form = useForm<CreateOrganisationInput>({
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
      const result = await api.post<CreateOrganisationResponse>(
        '/api/v1/auth/organisation',
        createOrganisationSchema.parse(raw),
      );
      setActiveBranchId(result.branch.id);
      await applyAccessToken(result.accessToken);
      toast.success(t.created(result.company.tradeName));
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.code === 'COMPANY_TIN_TAKEN') {
        form.setError('tin', { message: caught.message });
        return;
      }
      setError(caught instanceof ApiClientError ? caught.message : t.failed);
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

      <main className="mx-auto w-full max-w-5xl px-4 py-4 sm:px-6">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/30">
            <Rocket className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <p className="text-sm font-semibold text-brand-700">
              {t.greeting(user?.fullName ?? user?.username ?? '')}
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{t.title}</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">{t.subtitle}</p>
          </div>
        </div>

        <form
          onSubmit={onSubmit}
          noValidate
          className="mt-4 grid gap-x-8 gap-y-4 rounded-3xl border border-slate-200/70 bg-white px-6 py-5 shadow-pop lg:grid-cols-2"
        >
          <section className="space-y-4">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Building2 className="h-5 w-5 text-brand-600" aria-hidden /> {t.company}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={f.tin} required error={errors.tin?.message} hint={f.tinHint}>
                <input
                  className="field-input font-mono"
                  inputMode="numeric"
                  maxLength={9}
                  autoFocus
                  {...form.register('tin')}
                />
              </Field>
              <Field label={f.currency} error={errors.currency?.message}>
                <input
                  className="field-input uppercase"
                  maxLength={3}
                  {...form.register('currency')}
                />
              </Field>
              <Field label={f.legalName} required error={errors.legalName?.message}>
                <input className="field-input" {...form.register('legalName')} />
              </Field>
              <Field label={f.tradeName} required error={errors.tradeName?.message}>
                <input className="field-input" {...form.register('tradeName')} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={f.phone} error={errors.phone?.message}>
                <input className="field-input" type="tel" {...form.register('phone')} />
              </Field>
              <Field label={f.email} error={errors.email?.message}>
                <input className="field-input" type="email" {...form.register('email')} />
              </Field>
            </div>
            <label className="flex items-center gap-3 text-sm text-slate-700">
              <input
                type="checkbox"
                className="h-[18px] w-[18px] rounded border-slate-300 accent-brand-600"
                {...form.register('vatRegistered')}
              />
              {f.vatRegistered}
            </label>
          </section>

          <div className="space-y-4">
            <fieldset className="space-y-2 rounded-xl border border-slate-200 px-4 pb-3 pt-2">
              <legend className="px-1 text-sm font-semibold text-slate-800">{f.address}</legend>
              <p className="text-xs text-slate-500">{f.addressHint}</p>
              {([1, 2, 3] as const).map((n) => {
                const name = `addressLine${n}` as const;
                return (
                  <Field
                    key={n}
                    label={f.addressLine(n)}
                    required={n === 1}
                    error={errors[name]?.message}
                  >
                    <input className="field-input" {...form.register(name)} />
                  </Field>
                );
              })}
            </fieldset>
            <section className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <GitBranch className="h-5 w-5 text-brand-600" aria-hidden /> {t.branch}
              </h2>
              <Field
                label={t.branchName}
                required
                error={errors.branchName?.message}
                hint={t.branchHint}
              >
                <input className="field-input" {...form.register('branchName')} />
              </Field>
            </section>
          </div>

          {error && (
            <div className="lg:col-span-2">
              <AuthError>{error}</AuthError>
            </div>
          )}

          <div className="flex justify-end border-t border-slate-100 pt-4 lg:col-span-2">
            <Button
              type="submit"
              size="lg"
              disabled={isSubmitting}
              className="w-full rounded-xl shadow-lg shadow-brand-600/30 sm:w-auto"
              icon={
                isSubmitting ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Rocket className="h-5 w-5" />
                )
              }
            >
              {isSubmitting ? t.submitting : t.submit}
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
