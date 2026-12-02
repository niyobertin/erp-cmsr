import clsx from 'clsx';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  ApiClientError,
  createCompanySchema,
  type CompanyDto,
  type CreateCompanyInput,
} from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useSaveCompany } from './api.js';

const toValues = (company: CompanyDto | null): CreateCompanyInput => ({
  tin: company?.tin ?? '',
  legalName: company?.legalName ?? '',
  tradeName: company?.tradeName ?? '',
  addressLine1: company?.addressLine1 ?? '',
  addressLine2: company?.addressLine2 ?? '',
  addressLine3: company?.addressLine3 ?? '',
  phone: company?.phone ?? '',
  email: company?.email ?? '',
  vatRegistered: company?.vatRegistered ?? true,
  currency: company?.currency ?? 'RWF',
});

/** Create a company, or edit one (company = existing). The TIN is fixed after creation. */
export function CompanyFormDialog({
  open,
  company,
  onClose,
  onSaved,
}: {
  open: boolean;
  company: CompanyDto | null;
  onClose: () => void;
  onSaved: (company: CompanyDto) => void;
}) {
  return (
    <Drawer open={open} onClose={onClose} title={company ? en.org.editCompany : en.org.newCompany}>
      <CompanyForm
        company={company}
        onCancel={onClose}
        onSaved={onSaved}
        stickyFooter
        className="p-5"
      />
    </Drawer>
  );
}

/** The company form itself, used in the dialog and in the first-run setup. */
export function CompanyForm({
  company,
  onCancel,
  onSaved,
  submitLabel,
  className,
  stickyFooter = false,
}: {
  company: CompanyDto | null;
  onCancel?: () => void;
  onSaved: (company: CompanyDto) => void;
  submitLabel?: string;
  className?: string;
  /** Inside a Drawer: keep the buttons visible at the bottom while the form scrolls. */
  stickyFooter?: boolean;
}) {
  const save = useSaveCompany();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<CreateCompanyInput>({
    resolver: zodResolver(createCompanySchema),
    values: toValues(company),
  });
  const errors = form.formState.errors;

  const onSubmit = form.handleSubmit(async (raw) => {
    // Already validated by the resolver; parsing again gives the schema's output types.
    const { tin, ...rest } = createCompanySchema.parse(raw);
    setError(null);
    try {
      onSaved(
        await save.mutateAsync(
          company ? { id: company.id, values: rest } : { values: { tin, ...rest } },
        ),
      );
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className={clsx('space-y-5', className)}>
      {error && <ErrorState message={error} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={en.org.fields.tin}
          required={!company}
          error={errors.tin?.message}
          hint={company ? en.org.tinLocked : en.org.fields.tinHint}
        >
          <input
            className="field-input font-mono"
            inputMode="numeric"
            maxLength={9}
            readOnly={Boolean(company)}
            {...form.register('tin')}
          />
        </Field>
        <Field label={en.org.fields.currency} error={errors.currency?.message}>
          <input className="field-input uppercase" maxLength={3} {...form.register('currency')} />
        </Field>
        <Field label={en.org.fields.legalName} required error={errors.legalName?.message}>
          <input className="field-input" {...form.register('legalName')} />
        </Field>
        <Field label={en.org.fields.tradeName} required error={errors.tradeName?.message}>
          <input className="field-input" {...form.register('tradeName')} />
        </Field>
      </div>

      <fieldset className="space-y-3 rounded-xl border border-slate-200 p-4">
        <legend className="px-1 text-sm font-semibold text-slate-800">
          {en.org.fields.address}
        </legend>
        <p className="text-xs text-slate-500">{en.org.fields.addressHint}</p>
        {([1, 2, 3] as const).map((n) => {
          const name = `addressLine${n}` as const;
          return (
            <Field
              key={n}
              label={en.org.fields.addressLine(n)}
              required={n === 1}
              error={errors[name]?.message}
            >
              <input className="field-input" {...form.register(name)} />
            </Field>
          );
        })}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={en.org.fields.phone} error={errors.phone?.message}>
          <input className="field-input" type="tel" {...form.register('phone')} />
        </Field>
        <Field label={en.org.fields.email} error={errors.email?.message}>
          <input className="field-input" type="email" {...form.register('email')} />
        </Field>
      </div>
      <label className="flex items-center gap-3 text-sm text-slate-700">
        <input
          type="checkbox"
          className="h-[18px] w-[18px] rounded border-slate-300 accent-brand-600"
          {...form.register('vatRegistered')}
        />
        {en.org.fields.vatRegistered}
      </label>

      <div
        className={clsx(
          'flex justify-end gap-3 border-t border-slate-100 pt-4',
          stickyFooter && 'drawer-footer',
        )}
      >
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            {en.common.cancel}
          </Button>
        )}
        <Button
          type="submit"
          disabled={form.formState.isSubmitting}
          icon={<Save className="h-4 w-4" />}
        >
          {form.formState.isSubmitting
            ? en.common.saving
            : (submitLabel ?? (company ? en.common.save : en.org.newCompany))}
        </Button>
      </div>
    </form>
  );
}
