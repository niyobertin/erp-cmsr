import clsx from 'clsx';
import { BadgeCheck, Loader2, Save, SearchCheck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form';
import {
  ApiClientError,
  PRICE_GROUPS,
  createCustomerSchema,
  taxpayerAddress,
  updateCustomerSchema,
  type CustomerDto,
} from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useCreateCustomer, useTaxpayerLookup, useUpdateCustomer } from './api.js';
import { toTaxpayerCheck, type TaxpayerCheck } from './taxpayerCheck.js';

const t = en.customers;

type FormValues = {
  tin: string;
  name: string;
  isBusiness: boolean;
  mobile: string;
  email: string;
  address: string;
  priceGroup: string;
  creditLimit: string;
  paymentTermDays: string;
};

/** Validates with the API's own schema and maps each issue to its field. */
const resolver: Resolver<FormValues> = (values) => {
  const result = createCustomerSchema.safeParse(values);
  if (result.success) return { values, errors: {} };
  const errors: FieldErrors<FormValues> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof FormValues;
    errors[key] ??= { type: issue.code, message: issue.message };
  }
  return { values: {}, errors };
};

function initialValues(customer: CustomerDto | null): FormValues {
  return {
    tin: customer?.tin ?? '',
    name: customer?.name ?? '',
    isBusiness: customer?.isBusiness ?? false,
    mobile: customer?.mobile ?? '',
    email: customer?.email ?? '',
    address: customer?.address ?? '',
    priceGroup: customer?.priceGroup ? String(customer.priceGroup) : '',
    creditLimit: customer?.creditLimit ?? '0',
    paymentTermDays: String(customer?.paymentTermDays ?? 0),
  };
}

export function TaxpayerResult({ check }: { check: TaxpayerCheck }) {
  const ok = check.state === 'active';
  return (
    <div
      role="status"
      data-testid="taxpayer-result"
      className={clsx(
        'flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm',
        ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800',
      )}
    >
      {ok ? <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
      <span className="min-w-0">
        {check.state === 'active' && (
          <>
            <span className="block font-semibold">
              {check.taxpayer.name} · {t.taxpayer.active}
            </span>
            {taxpayerAddress(check.taxpayer) && <span className="block text-xs">{taxpayerAddress(check.taxpayer)}</span>}
          </>
        )}
        {check.state === 'discarded' && (
          <>
            <span className="block font-semibold">
              {check.taxpayer?.name ?? check.tin} · {t.taxpayer.discarded}
            </span>
            <span className="block text-xs">{check.message}</span>
          </>
        )}
        {(check.state === 'notFound' || check.state === 'error') && <span className="block font-semibold">{check.message}</span>}
      </span>
    </div>
  );
}

/**
 * Create and edit form for a customer (CMSR-38). "Check with RRA" looks the TIN up
 * (/customers/selectCustomer) and fills the name and address; a discarded or unknown TIN shows an
 * error. The API checks the TIN again on save, so an unchecked TIN cannot slip through.
 */
export function CustomerFormDialog({
  open,
  customer,
  onClose,
  onSaved,
}: {
  open: boolean;
  customer: CustomerDto | null;
  onClose: () => void;
  onSaved: (customer: CustomerDto, created: boolean) => void;
}) {
  const create = useCreateCustomer();
  const update = useUpdateCustomer();
  const lookup = useTaxpayerLookup();
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<TaxpayerCheck | null>(null);
  const form = useForm<FormValues>({ resolver, defaultValues: initialValues(customer) });
  const errors = form.formState.errors;
  const tin = useWatch({ control: form.control, name: 'tin' }).trim();
  const tinValid = /^\d{9}$/.test(tin);
  const shownCheck = check && check.tin === tin ? check : null;

  const checkTin = async () => {
    form.clearErrors('tin');
    if (!tinValid) return form.setError('tin', { message: 'A TIN has 9 digits' });
    try {
      const taxpayer = await lookup.mutateAsync(tin);
      setCheck(toTaxpayerCheck(tin, { taxpayer }));
      form.setValue('name', taxpayer.name.slice(0, 60), { shouldValidate: form.formState.isSubmitted });
      const address = taxpayerAddress(taxpayer);
      if (address) form.setValue('address', address.slice(0, 300));
    } catch (caught) {
      setCheck(toTaxpayerCheck(tin, { error: caught }));
    }
  };

  const onSubmit = form.handleSubmit(async (raw) => {
    setError(null);
    try {
      if (customer) {
        onSaved(await update.mutateAsync({ id: customer.id, values: { ...updateCustomerSchema.parse(raw), custNo: customer.custNo } }), false);
      } else {
        onSaved(await create.mutateAsync(createCustomerSchema.parse(raw)), true);
      }
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        if (caught.code === 'TAXPAYER_DISCARDED' || caught.code === 'TAXPAYER_NOT_FOUND') setCheck(toTaxpayerCheck(raw.tin.trim(), { error: caught }));
        const field = (caught.details as { field?: string } | undefined)?.field;
        if (field && field in initialValues(null)) return form.setError(field as keyof FormValues, { message: caught.message });
        return setError(caught.message);
      }
      setError(en.common.error);
    }
  });

  return (
    <Drawer open={open} onClose={onClose} title={customer ? t.editCustomer : t.newCustomer} className="max-w-xl">
      <form onSubmit={onSubmit} noValidate className="space-y-5 p-5">
        {error && <ErrorState message={error} />}

        <div className="rounded-xl bg-slate-50 px-4 py-3">
          <span className="block text-xs font-medium uppercase tracking-wide text-slate-500">{t.fields.custNo}</span>
          {customer ? (
            <code className="text-lg font-semibold text-slate-900">{customer.custNo}</code>
          ) : (
            <span className="mt-0.5 block text-sm italic text-slate-500">{t.fields.custNoNew}</span>
          )}
        </div>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t.sections.identity}</h3>
          <div>
            <span className="mb-1.5 block text-sm font-semibold text-slate-800">{t.fields.tin}</span>
            <div className="flex gap-2">
              <input
                className="field-input flex-1 font-mono"
                inputMode="numeric"
                maxLength={9}
                aria-label={t.fields.tin}
                aria-invalid={Boolean(errors.tin)}
                placeholder="100600570"
                {...form.register('tin')}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void checkTin();
                  }
                }}
              />
              <Button
                variant="secondary"
                disabled={!tinValid || lookup.isPending}
                onClick={() => void checkTin()}
                icon={lookup.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchCheck className="h-4 w-4" />}
              >
                {lookup.isPending ? t.fields.checking : t.fields.check}
              </Button>
            </div>
            {errors.tin?.message ? (
              <span role="alert" className="mt-1 block text-xs text-red-600">
                {errors.tin.message}
              </span>
            ) : (
              <span className="mt-1 block text-xs text-slate-500">{t.fields.tinHint}</span>
            )}
            {shownCheck && (
              <div className="mt-2">
                <TaxpayerResult check={shownCheck} />
              </div>
            )}
          </div>
          <Field label={t.fields.name} required error={errors.name?.message}>
            <input className="field-input" maxLength={60} aria-invalid={Boolean(errors.name)} {...form.register('name')} />
          </Field>
          <label className="flex items-start gap-3 text-sm text-slate-700">
            <input type="checkbox" className="mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600" {...form.register('isBusiness')} />
            <span>
              <span className="block font-medium">{t.fields.isBusiness}</span>
              <span className="block text-xs text-slate-500">{t.fields.isBusinessHint}</span>
            </span>
          </label>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t.sections.contact}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.fields.mobile} error={errors.mobile?.message} hint={t.fields.mobileHint}>
              <input className="field-input" inputMode="tel" maxLength={10} placeholder="0788123456" {...form.register('mobile')} />
            </Field>
            <Field label={t.fields.email} error={errors.email?.message}>
              <input className="field-input" type="email" maxLength={50} {...form.register('email')} />
            </Field>
          </div>
          <Field label={t.fields.address} error={errors.address?.message}>
            <input className="field-input" maxLength={300} {...form.register('address')} />
          </Field>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{t.sections.terms}</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t.fields.priceGroup} error={errors.priceGroup?.message}>
              <select className="field-input" {...form.register('priceGroup')}>
                <option value="">{t.fields.priceGroupNone}</option>
                {PRICE_GROUPS.map((group) => (
                  <option key={group} value={String(group)}>
                    {t.fields.priceGroupOption(group)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t.fields.creditLimit} error={errors.creditLimit?.message}>
              <input className="field-input text-right font-mono" inputMode="decimal" {...form.register('creditLimit')} />
            </Field>
            <Field label={t.fields.paymentTermDays} error={errors.paymentTermDays?.message}>
              <input className="field-input text-right font-mono" inputMode="numeric" {...form.register('paymentTermDays')} />
            </Field>
          </div>
        </section>

        <div className="drawer-footer flex justify-end gap-3 border-t border-slate-100">
          <Button variant="secondary" onClick={onClose}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting} icon={<Save className="h-4 w-4" />}>
            {form.formState.isSubmitting ? en.common.saving : customer ? en.common.save : t.newCustomer}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
