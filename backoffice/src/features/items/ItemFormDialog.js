import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { Check, Copy, Lock, Save } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { ApiClientError, CODE_CLASSES, ITEM_TAX_TYPES, PRODUCT_TYPES, createItemSchema, updateItemSchema, } from '@cmsr/shared';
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
const LEVELS = [1, 2, 3, 4, 5];
/** Validates with the API's own schema and maps each issue to its field. */
const resolver = (values) => {
    const result = createItemSchema.safeParse(values);
    if (result.success)
        return { values, errors: {} };
    const errors = {};
    for (const issue of result.error.issues) {
        const key = issue.path[0];
        errors[key] ??= { type: issue.code, message: issue.message };
    }
    return { values: {}, errors };
};
function initialValues(item) {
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
function apiErrorField(error) {
    const details = error.details;
    const field = details?.field ?? details?.fields?.[0];
    return field && field in initialValues(null) ? field : null;
}
/**
 * Create and edit form for an item (CMSR-34). The itemCd is never editable: "generated when you save"
 * for a new item, read-only with a copy button afterwards. After the item reached RRA (item.locked),
 * product type, origin and units are read-only too.
 */
export function ItemFormDialog({ open, item: initialItem, onClose, onSaved, }) {
    const create = useCreateItem();
    const update = useUpdateItem();
    const toast = useToast();
    const confirm = useConfirm();
    const [error, setError] = useState(null);
    const [item, setItem] = useState(initialItem);
    const [pickedClass, setPickedClass] = useState(null);
    const [copied, setCopied] = useState(false);
    const [tab, setTab] = useState('details');
    const existingClass = useItemClass(pickedClass ? null : (item?.itemClsCd ?? null));
    const form = useForm({ resolver, defaultValues: initialValues(initialItem) });
    const errors = form.formState.errors;
    const itemTyCd = useWatch({ control: form.control, name: 'itemTyCd' });
    const itemClsCd = useWatch({ control: form.control, name: 'itemClsCd' });
    const locked = item?.locked ?? false;
    const countries = useRraCodes(CODE_CLASSES.COUNTRY);
    const pkgUnits = useRraCodes(CODE_CLASSES.PACKAGING_UNIT);
    const qtyUnits = useRraCodes(CODE_CLASSES.QUANTITY_UNIT);
    const taxTypes = useRraCodes(CODE_CLASSES.TAX_TYPE);
    /** RRA lists that came back empty: their dropdowns stay disabled until RRA data is synced. */
    const missingLists = [
        [countries, t.fields.origin],
        [pkgUnits, t.fields.pkgUnit],
        [qtyUnits, t.fields.qtyUnit],
        [taxTypes, t.fields.taxType],
    ]
        .filter(([query]) => query.isSuccess && query.data.length === 0)
        .map(([, label]) => label);
    const isService = itemTyCd === 'SERVICE';
    const classValue = pickedClass ??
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
        if (!ok)
            return;
        try {
            if (item) {
                const saved = await update.mutateAsync({
                    id: item.id,
                    values: { ...updateItemSchema.parse(raw), itemCd: item.itemCd },
                });
                setItem(saved);
                onSaved(saved, false);
            }
            else {
                // The page closes the dialog and shows the generated itemCd in a toast.
                onSaved(await create.mutateAsync(createItemSchema.parse(raw)), true);
            }
        }
        catch (caught) {
            if (caught instanceof ApiClientError) {
                const field = apiErrorField(caught);
                if (field)
                    return form.setError(field, { message: caught.message });
                return setError(caught.message);
            }
            setError(en.common.error);
        }
    });
    const copyCode = async () => {
        if (!item)
            return;
        await navigator.clipboard.writeText(item.itemCd);
        setCopied(true);
        toast.success(t.fields.copied);
        setTimeout(() => setCopied(false), 1500);
    };
    /** Barcode scanners type the code and press Enter: keep the form open and move on. */
    const onBarcodeKey = (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            form.setFocus('batchNo');
        }
    };
    return (_jsxs(Drawer, { open: open, onClose: onClose, title: item ? t.editItem : t.newItem, className: "max-w-2xl", children: [item && item.itemTyCd !== 'SERVICE' && (_jsx("div", { role: "tablist", "aria-label": t.editItem, className: "flex gap-1 border-b border-slate-100 px-5 pt-3", children: ['details', 'composition'].map((key) => (_jsx("button", { type: "button", role: "tab", "aria-selected": tab === key, onClick: () => setTab(key), className: clsx('-mb-px border-b-2 px-3 py-2 text-sm font-medium transition', tab === key
                        ? 'border-brand-600 text-brand-700'
                        : 'border-transparent text-slate-500 hover:text-slate-800'), children: t.tabs[key] }, key))) })), item && tab === 'composition' && _jsx(CompositionEditor, { item: item, canManage: true }), _jsxs("form", { onSubmit: onSubmit, noValidate: true, className: clsx('space-y-5 p-5', tab === 'composition' && 'hidden'), children: [error && _jsx(ErrorState, { message: error }), missingLists.length > 0 && (_jsx("p", { role: "alert", className: "rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-800", children: t.missingRraCodes(missingLists) })), _jsxs("div", { className: "flex flex-wrap items-end gap-4 rounded-xl bg-slate-50 px-4 py-3", children: [_jsxs("div", { className: "min-w-0 flex-1", children: [_jsx("span", { className: "block text-xs font-medium uppercase tracking-wide text-slate-500", children: t.fields.itemCd }), item ? (_jsxs("span", { className: "mt-0.5 flex items-center gap-2", children: [_jsx("code", { className: "text-lg font-semibold text-slate-900", "data-testid": "item-code", children: item.itemCd }), _jsx("button", { type: "button", onClick: () => void copyCode(), "aria-label": t.fields.copy, title: t.fields.copy, className: "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-brand-600", children: copied ? (_jsx(Check, { className: "h-4 w-4", "aria-hidden": true })) : (_jsx(Copy, { className: "h-4 w-4", "aria-hidden": true })) })] })) : (_jsx("span", { className: "mt-0.5 block text-sm italic text-slate-500", children: t.fields.itemCdNew })), _jsx("span", { className: "mt-0.5 block text-xs text-slate-500", children: t.fields.itemCdHint })] }), locked && (_jsxs("span", { className: "flex max-w-sm items-start gap-2 text-xs text-amber-800", children: [_jsx(Lock, { className: "mt-0.5 h-3.5 w-3.5 shrink-0", "aria-hidden": true }), " ", t.lockedNote] }))] }), _jsxs("section", { className: "space-y-4", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: t.sections.rra }), _jsx(Field, { label: t.fields.itemClass, required: true, error: errors.itemClsCd?.message, hint: t.fields.itemClassHint, children: _jsx(Controller, { control: form.control, name: "itemClsCd", render: ({ field, fieldState }) => (_jsx(ItemClassPicker, { value: classValue, invalid: Boolean(fieldState.error), "aria-label": t.fields.itemClass, onChange: (row) => {
                                            setPickedClass(row);
                                            field.onChange(row?.code ?? '');
                                            const tax = row?.taxTyCd?.trim();
                                            if (tax && ITEM_TAX_TYPES.includes(tax)) {
                                                form.setValue('taxTyCd', tax, {
                                                    shouldValidate: form.formState.isSubmitted,
                                                });
                                            }
                                        } })) }) }), _jsxs("fieldset", { children: [_jsxs("legend", { className: "mb-1.5 text-sm font-semibold text-slate-800", children: [t.fields.type, " ", _jsx("span", { className: "text-red-500", children: "*" })] }), _jsx(Controller, { control: form.control, name: "itemTyCd", render: ({ field }) => (_jsx("div", { role: "radiogroup", "aria-label": t.fields.type, className: "grid gap-2 sm:grid-cols-3", children: PRODUCT_TYPES.map((type) => {
                                                const checked = field.value === type;
                                                return (_jsxs("label", { className: clsx('flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition', checked ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200', locked
                                                        ? 'cursor-not-allowed opacity-70'
                                                        : 'cursor-pointer hover:bg-slate-50'), children: [_jsx("input", { type: "radio", name: field.name, className: "mt-0.5 h-4 w-4 accent-brand-600", checked: checked, disabled: locked, onChange: () => {
                                                                field.onChange(type);
                                                                // A service has no stock: drop the stock-only fields (they are hidden below).
                                                                if (type === 'SERVICE') {
                                                                    form.setValue('barcode', '');
                                                                    form.setValue('batchNo', '');
                                                                    form.setValue('safetyQty', '');
                                                                    form.setValue('trackExpiry', false);
                                                                }
                                                            } }), _jsxs("span", { children: [_jsx("span", { className: "block font-medium text-slate-800", children: t.types[type] }), _jsx("span", { className: "block text-xs text-slate-500", children: t.typeHints[type] })] })] }, type));
                                            }) })) })] }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: t.fields.name, required: true, error: errors.name?.message, children: _jsx("input", { className: "field-input", autoComplete: "off", maxLength: 200, ...form.register('name') }) }), _jsx(Field, { label: t.fields.standardName, error: errors.standardName?.message, hint: t.fields.standardNameHint, children: _jsx("input", { className: "field-input", autoComplete: "off", maxLength: 200, ...form.register('standardName') }) }), _jsx(Field, { label: en.categories.select, error: errors.categoryId?.message, children: _jsx(Controller, { control: form.control, name: "categoryId", render: ({ field }) => (_jsx(CategorySelect, { value: field.value, onChange: field.onChange, emptyLabel: en.categories.none, keepId: initialItem?.categoryId ?? null, invalid: Boolean(errors.categoryId) })) }) })] }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [[
                                        ['originCountry', CODE_CLASSES.COUNTRY, t.fields.origin],
                                        ['pkgUnitCd', CODE_CLASSES.PACKAGING_UNIT, t.fields.pkgUnit],
                                        ['qtyUnitCd', CODE_CLASSES.QUANTITY_UNIT, t.fields.qtyUnit],
                                    ].map(([name, cls, label]) => (_jsx(Field, { label: label, required: true, error: errors[name]?.message, children: _jsx(Controller, { control: form.control, name: name, render: ({ field, fieldState }) => (_jsx(RraCodeSelect, { cls: cls, value: field.value, onChange: field.onChange, onBlur: field.onBlur, disabled: locked, invalid: Boolean(fieldState.error), "aria-label": label })) }) }, name))), _jsx(Field, { label: t.fields.taxType, required: true, error: errors.taxTyCd?.message, children: _jsx(Controller, { control: form.control, name: "taxTyCd", render: ({ field, fieldState }) => (_jsx(RraCodeSelect, { cls: CODE_CLASSES.TAX_TYPE, value: field.value, onChange: field.onChange, onBlur: field.onBlur, invalid: Boolean(fieldState.error), "aria-label": t.fields.taxType })) }) })] })] }), _jsxs("section", { className: "space-y-4", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: t.sections.prices }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-3", children: [_jsx(Field, { label: t.fields.defaultPrice, required: true, error: errors.defaultPrice?.message, children: _jsx("input", { className: "field-input text-right font-mono", inputMode: "decimal", autoComplete: "off", ...form.register('defaultPrice') }) }), LEVELS.map((level) => {
                                        const name = `priceL${level}`;
                                        return (_jsx(Field, { label: t.fields.priceLevel(level), error: errors[name]?.message, children: _jsx("input", { className: "field-input text-right font-mono", inputMode: "decimal", autoComplete: "off", placeholder: t.fields.priceLevelHint, ...form.register(name) }) }, name));
                                    })] })] }), _jsxs("section", { className: "space-y-4", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: isService ? t.sections.other : t.sections.stock }), !isService && (_jsxs("div", { className: "grid gap-4 sm:grid-cols-3", children: [_jsx(Field, { label: t.fields.barcode, error: errors.barcode?.message, hint: t.fields.barcodeHint, children: _jsx("input", { className: "field-input font-mono", autoComplete: "off", maxLength: 20, onKeyDown: onBarcodeKey, ...form.register('barcode') }) }), _jsx(Field, { label: t.fields.batchNo, error: errors.batchNo?.message, children: _jsx("input", { className: "field-input font-mono", autoComplete: "off", maxLength: 10, ...form.register('batchNo') }) }), _jsx(Field, { label: t.fields.safetyQty, error: errors.safetyQty?.message, hint: t.fields.safetyQtyHint, children: _jsx("input", { className: "field-input text-right font-mono", inputMode: "decimal", autoComplete: "off", ...form.register('safetyQty') }) })] })), _jsxs("div", { className: "grid gap-3 sm:grid-cols-2", children: [!isService && (_jsxs("label", { className: "flex items-start gap-3 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", ...form.register('trackExpiry') }), _jsxs("span", { children: [_jsx("span", { className: "block font-medium", children: t.fields.trackExpiry }), _jsx("span", { className: "block text-xs text-slate-500", children: t.fields.trackExpiryHint }), errors.trackExpiry?.message && (_jsx("span", { className: "block text-xs text-red-600", children: errors.trackExpiry.message }))] })] })), _jsxs("label", { className: "flex items-start gap-3 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", ...form.register('insuranceApplicable') }), _jsxs("span", { children: [_jsx("span", { className: "block font-medium", children: t.fields.insurance }), _jsx("span", { className: "block text-xs text-slate-500", children: t.fields.insuranceHint })] })] })] })] }), _jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", onClick: onClose, children: item ? en.common.dismiss : en.common.cancel }), _jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting ? en.common.saving : item ? en.common.save : t.newItem })] })] })] }));
}
//# sourceMappingURL=ItemFormDialog.js.map