import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { Loader2, Plus, Save, SearchCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { ApiClientError, createSupplierSchema } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { Badge, EmptyState, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { TaxpayerResult } from '../customers/CustomerFormDialog.js';
import { useTaxpayerLookup } from '../customers/api.js';
import { toTaxpayerCheck } from '../customers/taxpayerCheck.js';
import { ItemSearchPicker } from '../inventory/parts.js';
import { useCreateSupplier, useDeleteSupplierItemMap, useSupplierItemMaps, useUpdateSupplier, useUpsertSupplierItemMap } from './api.js';
const t = en.suppliers;
const resolver = (values) => {
    const result = createSupplierSchema.safeParse(values);
    if (result.success)
        return { values, errors: {} };
    const errors = {};
    for (const issue of result.error.issues) {
        const key = issue.path[0];
        errors[key] ??= { type: issue.code, message: issue.message };
    }
    return { values: {}, errors };
};
const initialValues = (supplier) => ({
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
export function SupplierDrawer({ open, supplier: initialSupplier, canWrite, onClose, onSaved, }) {
    const [supplier, setSupplier] = useState(initialSupplier);
    const [tab, setTab] = useState('details');
    return (_jsxs(Drawer, { open: open, onClose: onClose, title: supplier ? supplier.name : t.newSupplier, className: "max-w-2xl", children: [supplier && (_jsx("div", { role: "tablist", "aria-label": t.editSupplier, className: "flex gap-1 border-b border-slate-100 px-5 pt-3", children: ['details', 'maps', 'statement'].map((key) => (_jsxs("button", { type: "button", role: "tab", "aria-selected": tab === key, onClick: () => setTab(key), className: clsx('-mb-px border-b-2 px-3 py-2 text-sm font-medium transition', tab === key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'), children: [t.tabs[key], key === 'maps' && supplier.itemMapCount > 0 && _jsx("span", { className: "ml-1.5 text-xs text-slate-400", children: supplier.itemMapCount })] }, key))) })), tab === 'details' && (_jsx(DetailsForm, { supplier: supplier, canWrite: canWrite, onCancel: onClose, onSaved: (saved, created) => {
                    setSupplier(saved);
                    onSaved(saved, created);
                } })), tab === 'maps' && supplier && _jsx(ItemMappings, { supplierId: supplier.id, canWrite: canWrite }), tab === 'statement' && _jsx("div", { className: "p-5", children: _jsx(EmptyState, { message: t.statement }) })] }));
}
function DetailsForm({ supplier, canWrite, onCancel, onSaved, }) {
    const create = useCreateSupplier();
    const update = useUpdateSupplier();
    const lookup = useTaxpayerLookup();
    const [error, setError] = useState(null);
    const [check, setCheck] = useState(null);
    const form = useForm({ resolver, defaultValues: initialValues(supplier) });
    const errors = form.formState.errors;
    const tin = useWatch({ control: form.control, name: 'tin' }).trim();
    const tinValid = /^\d{9}$/.test(tin);
    const shownCheck = check && check.tin === tin ? check : null;
    const checkTin = async () => {
        if (!tinValid)
            return form.setError('tin', { message: 'A TIN has 9 digits' });
        try {
            const taxpayer = await lookup.mutateAsync(tin);
            setCheck(toTaxpayerCheck(tin, { taxpayer }));
            form.setValue('name', taxpayer.name.slice(0, 200), { shouldValidate: form.formState.isSubmitted });
            const place = [taxpayer.location, taxpayer.sector, taxpayer.district, taxpayer.province].filter(Boolean).join(', ');
            if (place && !form.getValues('address'))
                form.setValue('address', place.slice(0, 300));
        }
        catch (caught) {
            setCheck(toTaxpayerCheck(tin, { error: caught }));
        }
    };
    const onSubmit = form.handleSubmit(async (raw) => {
        setError(null);
        try {
            const values = createSupplierSchema.parse(raw);
            if (supplier)
                onSaved(await update.mutateAsync({ id: supplier.id, values }), false);
            else
                onSaved(await create.mutateAsync(values), true);
        }
        catch (caught) {
            if (caught instanceof ApiClientError) {
                const field = caught.details?.field;
                if (field && field in initialValues(null))
                    return form.setError(field, { message: caught.message });
                return setError(caught.message);
            }
            setError(en.common.error);
        }
    });
    return (_jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "space-y-5 p-5", children: [error && _jsx(ErrorState, { message: error }), _jsxs("fieldset", { disabled: !canWrite, className: "space-y-4", children: [_jsxs("div", { children: [_jsx("span", { className: "mb-1.5 block text-sm font-semibold text-slate-800", children: t.fields.tin }), _jsxs("div", { className: "flex gap-2", children: [_jsx("input", { className: "field-input flex-1 font-mono", inputMode: "numeric", maxLength: 9, "aria-label": t.fields.tin, "aria-invalid": Boolean(errors.tin), ...form.register('tin'), onKeyDown: (event) => {
                                            if (event.key === 'Enter') {
                                                event.preventDefault();
                                                void checkTin();
                                            }
                                        } }), _jsx(Button, { variant: "secondary", disabled: !tinValid || lookup.isPending, onClick: () => void checkTin(), icon: lookup.isPending ? _jsx(Loader2, { className: "h-4 w-4 animate-spin" }) : _jsx(SearchCheck, { className: "h-4 w-4" }), children: lookup.isPending ? t.fields.checking : t.fields.check })] }), errors.tin?.message ? (_jsx("span", { role: "alert", className: "mt-1 block text-xs text-red-600", children: errors.tin.message })) : (_jsx("span", { className: "mt-1 block text-xs text-slate-500", children: t.fields.tinHint })), shownCheck && (_jsx("div", { className: "mt-2", children: _jsx(TaxpayerResult, { check: shownCheck }) }))] }), _jsx(Field, { label: t.fields.name, required: true, error: errors.name?.message, children: _jsx("input", { className: "field-input", maxLength: 200, ...form.register('name') }) }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: t.fields.phone, error: errors.phone?.message, children: _jsx("input", { className: "field-input", inputMode: "tel", maxLength: 20, ...form.register('phone') }) }), _jsx(Field, { label: t.fields.email, error: errors.email?.message, children: _jsx("input", { className: "field-input", type: "email", maxLength: 100, ...form.register('email') }) })] }), _jsx(Field, { label: t.fields.address, error: errors.address?.message, children: _jsx("input", { className: "field-input", maxLength: 300, ...form.register('address') }) }), _jsx(Field, { label: t.fields.paymentTermDays, error: errors.paymentTermDays?.message, hint: t.fields.paymentTermDaysHint, className: "sm:w-1/2", children: _jsx("input", { className: "field-input text-right font-mono", inputMode: "numeric", ...form.register('paymentTermDays') }) })] }), canWrite && (_jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", onClick: onCancel, children: en.common.cancel }), _jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting ? en.common.saving : supplier ? en.common.save : t.newSupplier })] }))] }));
}
function ItemMappings({ supplierId, canWrite }) {
    const maps = useSupplierItemMaps(supplierId);
    const upsert = useUpsertSupplierItemMap(supplierId);
    const remove = useDeleteSupplierItemMap(supplierId);
    const toast = useToast();
    const confirm = useConfirm();
    const [code, setCode] = useState('');
    const [item, setItem] = useState(null);
    const [error, setError] = useState(null);
    const add = async () => {
        setError(null);
        if (!code.trim() || !item)
            return setError(!code.trim() ? 'Enter the supplier item code' : 'Choose our item');
        try {
            const saved = await upsert.mutateAsync({ supplierItemCd: code.trim(), itemId: item.id });
            toast.success(t.maps.saved(saved.supplierItemCd));
            setCode('');
            setItem(null);
        }
        catch (caught) {
            setError(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    const drop = async (supplierItemCd) => {
        const ok = await confirm({ title: t.maps.removeConfirm.title, message: t.maps.removeConfirm.text(supplierItemCd), confirmLabel: t.maps.removeConfirm.button });
        if (!ok)
            return;
        try {
            await remove.mutateAsync(supplierItemCd);
            toast.success(t.maps.removed(supplierItemCd));
        }
        catch (caught) {
            toast.error(caught instanceof Error ? caught.message : en.common.error);
        }
    };
    return (_jsxs("div", { className: "space-y-4 p-5", children: [_jsx("p", { className: "text-sm text-slate-600", children: t.maps.intro }), canWrite && (_jsxs("div", { className: "space-y-2 rounded-xl bg-slate-50 p-3", children: [_jsxs("div", { className: "grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]", children: [_jsx("input", { className: "field-input font-mono", maxLength: 20, "aria-label": t.maps.supplierItemCd, placeholder: t.maps.supplierItemCd, value: code, onChange: (event) => setCode(event.target.value) }), item ? (_jsxs("button", { type: "button", onClick: () => setItem(null), className: "field-input truncate text-left", title: item.name, children: [item.name, " ", _jsx("span", { className: "font-mono text-xs text-slate-500", children: item.itemCd })] })) : (_jsx(ItemSearchPicker, { onPick: setItem, placeholder: t.maps.pickItem, includeServices: true })), _jsx(Button, { icon: _jsx(Plus, { className: "h-4 w-4" }), disabled: upsert.isPending, onClick: () => void add(), children: t.maps.add })] }), error && (_jsx("p", { role: "alert", className: "text-xs text-red-600", children: error }))] })), maps.isLoading && _jsx(LoadingState, {}), maps.isError && _jsx(ErrorState, { message: maps.error.message, onRetry: () => void maps.refetch() }), maps.data?.data.length === 0 && _jsx(EmptyState, { message: t.maps.empty }), maps.data && maps.data.data.length > 0 && (_jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-3 py-2", children: t.maps.supplierItemCd }), _jsx("th", { className: "px-3 py-2", children: t.maps.ourItem }), canWrite && _jsx("th", { className: "rounded-r-lg px-3 py-2" })] }) }), _jsx("tbody", { children: maps.data.data.map((row) => (_jsxs("tr", { className: "border-b border-slate-100 last:border-0", children: [_jsx("td", { className: "px-3 py-2 font-mono text-xs", children: row.supplierItemCd }), _jsxs("td", { className: "px-3 py-2", children: [_jsx("span", { className: "font-medium text-slate-900", children: row.itemName }), ' ', _jsx("span", { className: "font-mono text-xs text-slate-500", children: row.itemCd }), !row.itemActive && (_jsx("span", { className: "ml-2", children: _jsx(Badge, { tone: "slate", children: t.maps.inactiveItem }) }))] }), canWrite && (_jsx("td", { className: "px-3 py-2 text-right", children: _jsx("button", { type: "button", "aria-label": t.maps.remove(row.supplierItemCd), title: t.maps.remove(row.supplierItemCd), onClick: () => void drop(row.supplierItemCd), className: "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:text-red-600", children: _jsx(Trash2, { className: "h-4 w-4" }) }) }))] }, row.supplierItemCd))) })] }))] }));
}
//# sourceMappingURL=SupplierDrawer.js.map