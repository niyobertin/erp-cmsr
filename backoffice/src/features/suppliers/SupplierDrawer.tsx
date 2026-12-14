import { SupplierStatementTab } from './SupplierStatementTab.js';
import clsx from 'clsx';
import { Loader2, Plus, Save, SearchCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form';
import { ApiClientError, createSupplierSchema, type ItemDto, type SupplierDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Badge, EmptyState, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { TaxpayerResult } from '../customers/CustomerFormDialog.js';
import { useTaxpayerLookup } from '../customers/api.js';
import { toTaxpayerCheck, type TaxpayerCheck } from '../customers/taxpayerCheck.js';
import { ItemSearchPicker } from '../inventory/parts.js';
import { useCreateSupplier, useDeleteSupplierItemMap, useSupplierItemMaps, useUpdateSupplier, useUpsertSupplierItemMap } from './api.js';

const t = en.suppliers;
type Tab = 'details' | 'maps' | 'statement';

type FormValues = { tin: string; name: string; phone: string; email: string; address: string; paymentTermDays: string };

const resolver: Resolver<FormValues> = (values) => {
  const result = createSupplierSchema.safeParse(values);
  if (result.success) return { values, errors: {} };
  const errors: FieldErrors<FormValues> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof FormValues;
    errors[key] ??= { type: issue.code, message: issue.message };
  }
  return { values: {}, errors };
};

const initialValues = (supplier: SupplierDto | null): FormValues => ({
  tin: supplier?.tin ?? '',
  name: supplier?.name ?? '',
  phone: supplier?.phone ?? '',
  email: supplier?.email ?? '',
  address: supplier?.address ?? '',
  paymentTermDays: String(supplier?.paymentTermDays ?? 0),
});

/**
 * Supplier drawer (CMSR-41): Details form (TIN check with RRA fills the name), Item mappings
 * (supplier item code → our item) and a Statement placeholder until step 50.
 */
export function SupplierDrawer({
  open,
  supplier: initialSupplier,
  canWrite,
  onClose,
  onSaved,
}: {
  open: boolean;
  supplier: SupplierDto | null;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (supplier: SupplierDto, created: boolean) => void;
}) {
  const [supplier, setSupplier] = useState(initialSupplier);
  const [tab, setTab] = useState<Tab>('details');
  return (
    <Drawer open={open} onClose={onClose} title={supplier ? supplier.name : t.newSupplier} className="max-w-2xl">
      {supplier && (
        <div role="tablist" aria-label={t.editSupplier} className="flex gap-1 border-b border-slate-100 px-5 pt-3">
          {(['details', 'maps', 'statement'] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={clsx(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition',
                tab === key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
              )}
            >
              {t.tabs[key]}
              {key === 'maps' && supplier.itemMapCount > 0 && <span className="ml-1.5 text-xs text-slate-400">{supplier.itemMapCount}</span>}
            </button>
          ))}
        </div>
      )}
      {tab === 'details' && (
        <DetailsForm
          supplier={supplier}
          canWrite={canWrite}
          onCancel={onClose}
          onSaved={(saved, created) => {
            setSupplier(saved);
            onSaved(saved, created);
          }}
        />
      )}
      {tab === 'maps' && supplier && <ItemMappings supplierId={supplier.id} canWrite={canWrite} />}
      {tab === 'statement' && supplier && <SupplierStatementTab supplierId={supplier.id} />}
    </Drawer>
  );
}

function DetailsForm({
  supplier,
  canWrite,
  onCancel,
  onSaved,
}: {
  supplier: SupplierDto | null;
  canWrite: boolean;
  onCancel: () => void;
  onSaved: (supplier: SupplierDto, created: boolean) => void;
}) {
  const create = useCreateSupplier();
  const update = useUpdateSupplier();
  const lookup = useTaxpayerLookup();
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<TaxpayerCheck | null>(null);
  const form = useForm<FormValues>({ resolver, defaultValues: initialValues(supplier) });
  const errors = form.formState.errors;
  const tin = useWatch({ control: form.control, name: 'tin' }).trim();
  const tinValid = /^\d{9}$/.test(tin);
  const shownCheck = check && check.tin === tin ? check : null;

  const checkTin = async () => {
    if (!tinValid) return form.setError('tin', { message: 'A TIN has 9 digits' });
    try {
      const taxpayer = await lookup.mutateAsync(tin);
      setCheck(toTaxpayerCheck(tin, { taxpayer }));
      form.setValue('name', taxpayer.name.slice(0, 200), { shouldValidate: form.formState.isSubmitted });
      const place = [taxpayer.location, taxpayer.sector, taxpayer.district, taxpayer.province].filter(Boolean).join(', ');
      if (place && !form.getValues('address')) form.setValue('address', place.slice(0, 300));
    } catch (caught) {
      setCheck(toTaxpayerCheck(tin, { error: caught }));
    }
  };

  const onSubmit = form.handleSubmit(async (raw) => {
    setError(null);
    try {
      const values = createSupplierSchema.parse(raw);
      if (supplier) onSaved(await update.mutateAsync({ id: supplier.id, values }), false);
      else onSaved(await create.mutateAsync(values), true);
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        const field = (caught.details as { field?: string } | undefined)?.field;
        if (field && field in initialValues(null)) return form.setError(field as keyof FormValues, { message: caught.message });
        return setError(caught.message);
      }
      setError(en.common.error);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5 p-5">
      {error && <ErrorState message={error} />}
      <fieldset disabled={!canWrite} className="space-y-4">
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-slate-800">{t.fields.tin}</span>
          <div className="flex gap-2">
            <input
              className="field-input flex-1 font-mono"
              inputMode="numeric"
              maxLength={9}
              aria-label={t.fields.tin}
              aria-invalid={Boolean(errors.tin)}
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
          <input className="field-input" maxLength={200} {...form.register('name')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.fields.phone} error={errors.phone?.message}>
            <input className="field-input" inputMode="tel" maxLength={20} {...form.register('phone')} />
          </Field>
          <Field label={t.fields.email} error={errors.email?.message}>
            <input className="field-input" type="email" maxLength={100} {...form.register('email')} />
          </Field>
        </div>
        <Field label={t.fields.address} error={errors.address?.message}>
          <input className="field-input" maxLength={300} {...form.register('address')} />
        </Field>
        <Field label={t.fields.paymentTermDays} error={errors.paymentTermDays?.message} hint={t.fields.paymentTermDaysHint} className="sm:w-1/2">
          <input className="field-input text-right font-mono" inputMode="numeric" {...form.register('paymentTermDays')} />
        </Field>
      </fieldset>
      {canWrite && (
        <div className="drawer-footer flex justify-end gap-3 border-t border-slate-100">
          <Button variant="secondary" onClick={onCancel}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={form.formState.isSubmitting} icon={<Save className="h-4 w-4" />}>
            {form.formState.isSubmitting ? en.common.saving : supplier ? en.common.save : t.newSupplier}
          </Button>
        </div>
      )}
    </form>
  );
}

function ItemMappings({ supplierId, canWrite }: { supplierId: string; canWrite: boolean }) {
  const maps = useSupplierItemMaps(supplierId);
  const upsert = useUpsertSupplierItemMap(supplierId);
  const remove = useDeleteSupplierItemMap(supplierId);
  const toast = useToast();
  const confirm = useConfirm();
  const [code, setCode] = useState('');
  const [item, setItem] = useState<ItemDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setError(null);
    if (!code.trim() || !item) return setError(!code.trim() ? 'Enter the supplier item code' : 'Choose our item');
    try {
      const saved = await upsert.mutateAsync({ supplierItemCd: code.trim(), itemId: item.id });
      toast.success(t.maps.saved(saved.supplierItemCd));
      setCode('');
      setItem(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  const drop = async (supplierItemCd: string) => {
    const ok = await confirm({ title: t.maps.removeConfirm.title, message: t.maps.removeConfirm.text(supplierItemCd), confirmLabel: t.maps.removeConfirm.button });
    if (!ok) return;
    try {
      await remove.mutateAsync(supplierItemCd);
      toast.success(t.maps.removed(supplierItemCd));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <div className="space-y-4 p-5">
      <p className="text-sm text-slate-600">{t.maps.intro}</p>
      {canWrite && (
        <div className="space-y-2 rounded-xl bg-slate-50 p-3">
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
            <input
              className="field-input font-mono"
              maxLength={20}
              aria-label={t.maps.supplierItemCd}
              placeholder={t.maps.supplierItemCd}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            {item ? (
              <button type="button" onClick={() => setItem(null)} className="field-input truncate text-left" title={item.name}>
                {item.name} <span className="font-mono text-xs text-slate-500">{item.itemCd}</span>
              </button>
            ) : (
              <ItemSearchPicker onPick={setItem} placeholder={t.maps.pickItem} includeServices />
            )}
            <Button icon={<Plus className="h-4 w-4" />} disabled={upsert.isPending} onClick={() => void add()}>
              {t.maps.add}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-red-600">
              {error}
            </p>
          )}
        </div>
      )}
      {maps.isLoading && <LoadingState />}
      {maps.isError && <ErrorState message={maps.error.message} onRetry={() => void maps.refetch()} />}
      {maps.data?.data.length === 0 && <EmptyState message={t.maps.empty} />}
      {maps.data && maps.data.data.length > 0 && (
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
              <th className="rounded-l-lg px-3 py-2">{t.maps.supplierItemCd}</th>
              <th className="px-3 py-2">{t.maps.ourItem}</th>
              {canWrite && <th className="rounded-r-lg px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {maps.data.data.map((row) => (
              <tr key={row.supplierItemCd} className="border-b border-slate-100 last:border-0">
                <td className="px-3 py-2 font-mono text-xs">{row.supplierItemCd}</td>
                <td className="px-3 py-2">
                  <span className="font-medium text-slate-900">{row.itemName}</span>{' '}
                  <span className="font-mono text-xs text-slate-500">{row.itemCd}</span>
                  {!row.itemActive && (
                    <span className="ml-2">
                      <Badge tone="slate">{t.maps.inactiveItem}</Badge>
                    </span>
                  )}
                </td>
                {canWrite && (
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      aria-label={t.maps.remove(row.supplierItemCd)}
                      title={t.maps.remove(row.supplierItemCd)}
                      onClick={() => void drop(row.supplierItemCd)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
