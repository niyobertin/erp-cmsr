import clsx from 'clsx';
import { Check, Copy, Lock, Save } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { Controller, useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form';
import {
  ApiClientError,
  CODE_CLASSES,
  ITEM_TAX_TYPES,
  PRODUCT_TYPES,
  createItemSchema,
  updateItemSchema,
  type ItemClassDto,
  type ItemDto,
  type ItemTaxType,
  type ProductType,
} from '@cmsr/shared';
import { ItemClassPicker } from '../../components/rra/ItemClassPicker.js';
import { RraCodeSelect } from '../../components/rra/RraCodeSelect.js';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useRraCodes } from '../rra/api.js';
import { CategorySelect } from '../categories/CategorySelect.js';
import { CompositionEditor } from './CompositionEditor.js';
import { useCreateItem, useItemClass, useUpdateItem } from './api.js';

const t = en.items;
const LEVELS = [1, 2, 3, 4, 5] as const;
type LevelField = `priceL${(typeof LEVELS)[number]}`;

type FormValues = {
  itemClsCd: string;
  itemTyCd: ProductType;
  name: string;
  standardName: string;
  categoryId: string;
  originCountry: string;
  pkgUnitCd: string;
  qtyUnitCd: string;
  taxTyCd: string;
  defaultPrice: string;
  priceL1: string;
  priceL2: string;
  priceL3: string;
  priceL4: string;
  priceL5: string;
  barcode: string;
  batchNo: string;
  safetyQty: string;
  trackExpiry: boolean;
  insuranceApplicable: boolean;
};

/** Validates with the API's own schema and maps each issue to its field. */
const resolver: Resolver<FormValues> = (values) => {
  const result = createItemSchema.safeParse(values);
  if (result.success) return { values, errors: {} };
  const errors: FieldErrors<FormValues> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof FormValues;
    errors[key] ??= { type: issue.code, message: issue.message };
  }
  return { values: {}, errors };
};

function initialValues(item: ItemDto | null): FormValues {
  return {
    itemClsCd: item?.itemClsCd ?? '',
    itemTyCd: item?.itemTyCd ?? 'FINISHED_PRODUCT',
    name: item?.name ?? '',
    standardName: item?.standardName ?? '',
    categoryId: item?.categoryId ?? '',
    originCountry: item?.originCountry ?? 'RW',
    pkgUnitCd: item?.pkgUnitCd ?? '',
    qtyUnitCd: item?.qtyUnitCd ?? '',
    taxTyCd: item?.taxTyCd ?? '',
    defaultPrice: item?.defaultPrice ?? '',
    priceL1: item?.priceL1 ?? '',
    priceL2: item?.priceL2 ?? '',
    priceL3: item?.priceL3 ?? '',
    priceL4: item?.priceL4 ?? '',
    priceL5: item?.priceL5 ?? '',
    barcode: item?.barcode ?? '',
    batchNo: item?.batchNo ?? '',
    safetyQty: item?.safetyQty ?? '',
    trackExpiry: item?.trackExpiry ?? false,
    insuranceApplicable: item?.insuranceApplicable ?? false,
  };
}

/** Fields the API reports in error details (`details.field` / `details.fields`). */
function apiErrorField(error: ApiClientError): keyof FormValues | null {
  const details = error.details as { field?: string; fields?: string[] } | undefined;
  const field = details?.field ?? details?.fields?.[0];
  return field && field in initialValues(null) ? (field as keyof FormValues) : null;
}

/**
 * Create and edit form for an item (CMSR-34). The itemCd is never editable: "generated when you save"
 * for a new item, read-only with a copy button afterwards. After the item reached RRA (item.locked),
 * product type, origin and units are read-only too.
 */
export function ItemFormDialog({
  open,
  item: initialItem,
  onClose,
  onSaved,
}: {
  open: boolean;
  item: ItemDto | null;
  onClose: () => void;
  onSaved: (item: ItemDto, created: boolean) => void;
}) {
  const create = useCreateItem();
  const update = useUpdateItem();
  const toast = useToast();
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [item, setItem] = useState(initialItem);
  const [pickedClass, setPickedClass] = useState<ItemClassDto | null>(null);
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<'details' | 'composition'>('details');
  const existingClass = useItemClass(pickedClass ? null : (item?.itemClsCd ?? null));

  const form = useForm<FormValues>({ resolver, defaultValues: initialValues(initialItem) });
  const errors = form.formState.errors;
  const itemTyCd = useWatch({ control: form.control, name: 'itemTyCd' });
  const itemClsCd = useWatch({ control: form.control, name: 'itemClsCd' });
  const locked = item?.locked ?? false;
  const countries = useRraCodes(CODE_CLASSES.COUNTRY);
  const pkgUnits = useRraCodes(CODE_CLASSES.PACKAGING_UNIT);
  const qtyUnits = useRraCodes(CODE_CLASSES.QUANTITY_UNIT);
  const taxTypes = useRraCodes(CODE_CLASSES.TAX_TYPE);
  /** RRA lists that came back empty: their dropdowns stay disabled until RRA data is synced. */
  const missingLists = (
    [
      [countries, t.fields.origin],
      [pkgUnits, t.fields.pkgUnit],
      [qtyUnits, t.fields.qtyUnit],
      [taxTypes, t.fields.taxType],
    ] as const
  )
    .filter(([query]) => query.isSuccess && query.data.length === 0)
    .map(([, label]) => label);
  const isService = itemTyCd === 'SERVICE';

  const classValue: ItemClassDto | null =
    pickedClass ??
    existingClass.data ??
    (itemClsCd
      ? {
          code: itemClsCd,
          name: existingClass.isLoading ? en.common.loading : '',
          level: 0,
          taxTyCd: null,
          majorTarget: null,
          active: true,
        }
      : null);

  const onSubmit = form.handleSubmit(async (raw) => {
    setError(null);
    // Every save is queued for RRA (CMSR-35): ask first.
    const ok = await confirm({
      title: item ? t.saveConfirm.editTitle : t.saveConfirm.createTitle,
      message: t.saveConfirm.text(raw.name.trim() || t.newItem),
      confirmLabel: item ? t.saveConfirm.editButton : t.saveConfirm.createButton,
      danger: false,
    });
    if (!ok) return;
    try {
      if (item) {
        const saved = await update.mutateAsync({
          id: item.id,
          values: { ...updateItemSchema.parse(raw), itemCd: item.itemCd },
        });
        setItem(saved);
        onSaved(saved, false);
      } else {
        // The page closes the dialog and shows the generated itemCd in a toast.
        onSaved(await create.mutateAsync(createItemSchema.parse(raw)), true);
      }
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        const field = apiErrorField(caught);
        if (field) return form.setError(field, { message: caught.message });
        return setError(caught.message);
      }
      setError(en.common.error);
    }
  });

  const copyCode = async () => {
    if (!item) return;
    await navigator.clipboard.writeText(item.itemCd);
    setCopied(true);
    toast.success(t.fields.copied);
    setTimeout(() => setCopied(false), 1500);
  };

  /** Barcode scanners type the code and press Enter: keep the form open and move on. */
  const onBarcodeKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      form.setFocus('batchNo');
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={item ? t.editItem : t.newItem}
      className="max-w-2xl"
    >
      {item && item.itemTyCd !== 'SERVICE' && (
        <div role="tablist" aria-label={t.editItem} className="flex gap-1 border-b border-slate-100 px-5 pt-3">
          {(['details', 'composition'] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={clsx(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition',
                tab === key
                  ? 'border-brand-600 text-brand-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800',
              )}
            >
              {t.tabs[key]}
            </button>
          ))}
        </div>
      )}
      {item && tab === 'composition' && <CompositionEditor item={item} canManage />}
      <form
        onSubmit={onSubmit}
        noValidate
        className={clsx('space-y-5 p-5', tab === 'composition' && 'hidden')}
      >
        {error && <ErrorState message={error} />}
        {missingLists.length > 0 && (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
            {t.missingRraCodes(missingLists)}
          </p>
        )}

        <div className="flex flex-wrap items-end gap-4 rounded-xl bg-slate-50 px-4 py-3">
          <div className="min-w-0 flex-1">
            <span className="block text-xs font-medium uppercase tracking-wide text-slate-500">
              {t.fields.itemCd}
            </span>
            {item ? (
              <span className="mt-0.5 flex items-center gap-2">
                <code className="text-lg font-semibold text-slate-900" data-testid="item-code">
                  {item.itemCd}
                </code>
                <button
                  type="button"
                  onClick={() => void copyCode()}
                  aria-label={t.fields.copy}
                  title={t.fields.copy}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-brand-600"
                >
                  {copied ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden />
                  )}
                </button>
              </span>
            ) : (
              <span className="mt-0.5 block text-sm italic text-slate-500">
                {t.fields.itemCdNew}
              </span>
            )}
            <span className="mt-0.5 block text-xs text-slate-500">{t.fields.itemCdHint}</span>
          </div>
          {locked && (
            <span className="flex max-w-sm items-start gap-2 text-xs text-amber-800">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {t.lockedNote}
            </span>
          )}
        </div>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            {t.sections.rra}
          </h3>
          <Field
            label={t.fields.itemClass}
            required
            error={errors.itemClsCd?.message}
            hint={t.fields.itemClassHint}
          >
            <Controller
              control={form.control}
              name="itemClsCd"
              render={({ field, fieldState }) => (
                <ItemClassPicker
                  value={classValue}
                  invalid={Boolean(fieldState.error)}
                  aria-label={t.fields.itemClass}
                  onChange={(row) => {
                    setPickedClass(row);
                    field.onChange(row?.code ?? '');
                    const tax = row?.taxTyCd?.trim();
                    if (tax && (ITEM_TAX_TYPES as readonly string[]).includes(tax)) {
                      form.setValue('taxTyCd', tax as ItemTaxType, {
                        shouldValidate: form.formState.isSubmitted,
                      });
                    }
                  }}
                />
              )}
            />
          </Field>

          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-slate-800">
              {t.fields.type} <span className="text-red-500">*</span>
            </legend>
            <Controller
              control={form.control}
              name="itemTyCd"
              render={({ field }) => (
                <div
                  role="radiogroup"
                  aria-label={t.fields.type}
                  className="grid gap-2 sm:grid-cols-3"
                >
                  {PRODUCT_TYPES.map((type) => {
                    const checked = field.value === type;
                    return (
                      <label
                        key={type}
                        className={clsx(
                          'flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition',
                          checked ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200',
                          locked
                            ? 'cursor-not-allowed opacity-70'
                            : 'cursor-pointer hover:bg-slate-50',
                        )}
                      >
                        <input
                          type="radio"
                          name={field.name}
                          className="mt-0.5 h-4 w-4 accent-brand-600"
                          checked={checked}
                          disabled={locked}
                          onChange={() => {
                            field.onChange(type);
                            // A service has no stock: drop the stock-only fields (they are hidden below).
                            if (type === 'SERVICE') {
                              form.setValue('barcode', '');
                              form.setValue('batchNo', '');
                              form.setValue('safetyQty', '');
                              form.setValue('trackExpiry', false);
                            }
                          }}
                        />
                        <span>
                          <span className="block font-medium text-slate-800">{t.types[type]}</span>
                          <span className="block text-xs text-slate-500">{t.typeHints[type]}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            />
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t.fields.name} required error={errors.name?.message}>
              <input
                className="field-input"
                autoComplete="off"
                maxLength={200}
                {...form.register('name')}
              />
            </Field>
            <Field
              label={t.fields.standardName}
              error={errors.standardName?.message}
              hint={t.fields.standardNameHint}
            >
              <input
                className="field-input"
                autoComplete="off"
                maxLength={200}
                {...form.register('standardName')}
              />
            </Field>
            <Field label={en.categories.select} error={errors.categoryId?.message}>
              <Controller
                control={form.control}
                name="categoryId"
                render={({ field }) => (
                  <CategorySelect
                    value={field.value}
                    onChange={field.onChange}
                    emptyLabel={en.categories.none}
                    keepId={initialItem?.categoryId ?? null}
                    invalid={Boolean(errors.categoryId)}
                  />
                )}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {(
              [
                ['originCountry', CODE_CLASSES.COUNTRY, t.fields.origin],
                ['pkgUnitCd', CODE_CLASSES.PACKAGING_UNIT, t.fields.pkgUnit],
                ['qtyUnitCd', CODE_CLASSES.QUANTITY_UNIT, t.fields.qtyUnit],
              ] as const
            ).map(([name, cls, label]) => (
              <Field key={name} label={label} required error={errors[name]?.message}>
                <Controller
                  control={form.control}
                  name={name}
                  render={({ field, fieldState }) => (
                    <RraCodeSelect
                      cls={cls}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      disabled={locked}
                      invalid={Boolean(fieldState.error)}
                      aria-label={label}
                    />
                  )}
                />
              </Field>
            ))}
            <Field label={t.fields.taxType} required error={errors.taxTyCd?.message}>
              <Controller
                control={form.control}
                name="taxTyCd"
                render={({ field, fieldState }) => (
                  <RraCodeSelect
                    cls={CODE_CLASSES.TAX_TYPE}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    invalid={Boolean(fieldState.error)}
                    aria-label={t.fields.taxType}
                  />
                )}
              />
            </Field>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            {t.sections.prices}
          </h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t.fields.defaultPrice} required error={errors.defaultPrice?.message}>
              <input
                className="field-input text-right font-mono"
                inputMode="decimal"
                autoComplete="off"
                {...form.register('defaultPrice')}
              />
            </Field>
            {LEVELS.map((level) => {
              const name: LevelField = `priceL${level}`;
              return (
                <Field key={name} label={t.fields.priceLevel(level)} error={errors[name]?.message}>
                  <input
                    className="field-input text-right font-mono"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={t.fields.priceLevelHint}
                    {...form.register(name)}
                  />
                </Field>
              );
            })}
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            {isService ? t.sections.other : t.sections.stock}
          </h3>
          {!isService && (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                label={t.fields.barcode}
                error={errors.barcode?.message}
                hint={t.fields.barcodeHint}
              >
                <input
                  className="field-input font-mono"
                  autoComplete="off"
                  maxLength={20}
                  onKeyDown={onBarcodeKey}
                  {...form.register('barcode')}
                />
              </Field>
              <Field label={t.fields.batchNo} error={errors.batchNo?.message}>
                <input
                  className="field-input font-mono"
                  autoComplete="off"
                  maxLength={10}
                  {...form.register('batchNo')}
                />
              </Field>
              <Field
                label={t.fields.safetyQty}
                error={errors.safetyQty?.message}
                hint={t.fields.safetyQtyHint}
              >
                <input
                  className="field-input text-right font-mono"
                  inputMode="decimal"
                  autoComplete="off"
                  {...form.register('safetyQty')}
                />
              </Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {!isService && (
              <label className="flex items-start gap-3 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600"
                  {...form.register('trackExpiry')}
                />
                <span>
                  <span className="block font-medium">{t.fields.trackExpiry}</span>
                  <span className="block text-xs text-slate-500">{t.fields.trackExpiryHint}</span>
                  {errors.trackExpiry?.message && (
                    <span className="block text-xs text-red-600">{errors.trackExpiry.message}</span>
                  )}
                </span>
              </label>
            )}
            <label className="flex items-start gap-3 text-sm text-slate-700">
              <input
                type="checkbox"
                className="mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600"
                {...form.register('insuranceApplicable')}
              />
              <span>
                <span className="block font-medium">{t.fields.insurance}</span>
                <span className="block text-xs text-slate-500">{t.fields.insuranceHint}</span>
              </span>
            </label>
          </div>
        </section>

        <div className="drawer-footer flex justify-end gap-3 border-t border-slate-100">
          <Button variant="secondary" onClick={onClose}>
            {item ? en.common.dismiss : en.common.cancel}
          </Button>
          <Button
            type="submit"
            disabled={form.formState.isSubmitting}
            icon={<Save className="h-4 w-4" />}
          >
            {form.formState.isSubmitting ? en.common.saving : item ? en.common.save : t.newItem}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
