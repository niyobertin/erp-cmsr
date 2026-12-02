import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import clsx from 'clsx';
import { BadgeCheck, Loader2, Save, SearchCheck, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { ApiClientError, PRICE_GROUPS, createCustomerSchema, taxpayerAddress, updateCustomerSchema, } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { en } from '../../i18n/en.js';
import { useCreateCustomer, useTaxpayerLookup, useUpdateCustomer } from './api.js';
import { toTaxpayerCheck } from './taxpayerCheck.js';
const t = en.customers;
/** Validates with the API's own schema and maps each issue to its field. */
const resolver = (values) => {
    const result = createCustomerSchema.safeParse(values);
    if (result.success)
        return { values, errors: {} };
    const errors = {};
    for (const issue of result.error.issues) {
        const key = issue.path[0];
        errors[key] ??= { type: issue.code, message: issue.message };
    }
    return { values: {}, errors };
};
function initialValues(customer) {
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
export function TaxpayerResult({ check }) {
    const ok = check.state === 'active';
    return (_jsxs("div", { role: "status", "data-testid": "taxpayer-result", className: clsx('flex items-start gap-2 rounded-lg px-3 py-2.5 text-sm', ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'), children: [ok ? _jsx(BadgeCheck, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }) : _jsx(XCircle, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }), _jsxs("span", { className: "min-w-0", children: [check.state === 'active' && (_jsxs(_Fragment, { children: [_jsxs("span", { className: "block font-semibold", children: [check.taxpayer.name, " \u00B7 ", t.taxpayer.active] }), taxpayerAddress(check.taxpayer) && _jsx("span", { className: "block text-xs", children: taxpayerAddress(check.taxpayer) })] })), check.state === 'discarded' && (_jsxs(_Fragment, { children: [_jsxs("span", { className: "block font-semibold", children: [check.taxpayer?.name ?? check.tin, " \u00B7 ", t.taxpayer.discarded] }), _jsx("span", { className: "block text-xs", children: check.message })] })), (check.state === 'notFound' || check.state === 'error') && _jsx("span", { className: "block font-semibold", children: check.message })] })] }));
}
/**
 * Create and edit form for a customer (CMSR-38). "Check with RRA" looks the TIN up
 * (/customers/selectCustomer) and fills the name and address; a discarded or unknown TIN shows an
 * error. The API checks the TIN again on save, so an unchecked TIN cannot slip through.
 */
export function CustomerFormDialog({ open, customer, onClose, onSaved, }) {
    const create = useCreateCustomer();
    const update = useUpdateCustomer();
    const lookup = useTaxpayerLookup();
    const [error, setError] = useState(null);
    const [check, setCheck] = useState(null);
    const form = useForm({ resolver, defaultValues: initialValues(customer) });
    const errors = form.formState.errors;
    const tin = useWatch({ control: form.control, name: 'tin' }).trim();
    const tinValid = /^\d{9}$/.test(tin);
    const shownCheck = check && check.tin === tin ? check : null;
    const checkTin = async () => {
        form.clearErrors('tin');
        if (!tinValid)
            return form.setError('tin', { message: 'A TIN has 9 digits' });
        try {
            const taxpayer = await lookup.mutateAsync(tin);
            setCheck(toTaxpayerCheck(tin, { taxpayer }));
            form.setValue('name', taxpayer.name.slice(0, 60), { shouldValidate: form.formState.isSubmitted });
            const address = taxpayerAddress(taxpayer);
            if (address)
                form.setValue('address', address.slice(0, 300));
        }
        catch (caught) {
            setCheck(toTaxpayerCheck(tin, { error: caught }));
        }
    };
    const onSubmit = form.handleSubmit(async (raw) => {
        setError(null);
        try {
            if (customer) {
                onSaved(await update.mutateAsync({ id: customer.id, values: { ...updateCustomerSchema.parse(raw), custNo: customer.custNo } }), false);
            }
            else {
                onSaved(await create.mutateAsync(createCustomerSchema.parse(raw)), true);
            }
        }
        catch (caught) {
            if (caught instanceof ApiClientError) {
                if (caught.code === 'TAXPAYER_DISCARDED' || caught.code === 'TAXPAYER_NOT_FOUND')
                    setCheck(toTaxpayerCheck(raw.tin.trim(), { error: caught }));
                const field = caught.details?.field;
                if (field && field in initialValues(null))
                    return form.setError(field, { message: caught.message });
                return setError(caught.message);
            }
            setError(en.common.error);
        }
    });
    return (_jsx(Drawer, { open: open, onClose: onClose, title: customer ? t.editCustomer : t.newCustomer, className: "max-w-xl", children: _jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "space-y-5 p-5", children: [error && _jsx(ErrorState, { message: error }), _jsxs("div", { className: "rounded-xl bg-slate-50 px-4 py-3", children: [_jsx("span", { className: "block text-xs font-medium uppercase tracking-wide text-slate-500", children: t.fields.custNo }), customer ? (_jsx("code", { className: "text-lg font-semibold text-slate-900", children: customer.custNo })) : (_jsx("span", { className: "mt-0.5 block text-sm italic text-slate-500", children: t.fields.custNoNew }))] }), _jsxs("section", { className: "space-y-4", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: t.sections.identity }), _jsxs("div", { children: [_jsx("span", { className: "mb-1.5 block text-sm font-semibold text-slate-800", children: t.fields.tin }), _jsxs("div", { className: "flex gap-2", children: [_jsx("input", { className: "field-input flex-1 font-mono", inputMode: "numeric", maxLength: 9, "aria-label": t.fields.tin, "aria-invalid": Boolean(errors.tin), placeholder: "100600570", ...form.register('tin'), onKeyDown: (event) => {
                                                if (event.key === 'Enter') {
                                                    event.preventDefault();
                                                    void checkTin();
                                                }
                                            } }), _jsx(Button, { variant: "secondary", disabled: !tinValid || lookup.isPending, onClick: () => void checkTin(), icon: lookup.isPending ? _jsx(Loader2, { className: "h-4 w-4 animate-spin" }) : _jsx(SearchCheck, { className: "h-4 w-4" }), children: lookup.isPending ? t.fields.checking : t.fields.check })] }), errors.tin?.message ? (_jsx("span", { role: "alert", className: "mt-1 block text-xs text-red-600", children: errors.tin.message })) : (_jsx("span", { className: "mt-1 block text-xs text-slate-500", children: t.fields.tinHint })), shownCheck && (_jsx("div", { className: "mt-2", children: _jsx(TaxpayerResult, { check: shownCheck }) }))] }), _jsx(Field, { label: t.fields.name, required: true, error: errors.name?.message, children: _jsx("input", { className: "field-input", maxLength: 60, "aria-invalid": Boolean(errors.name), ...form.register('name') }) }), _jsxs("label", { className: "flex items-start gap-3 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", ...form.register('isBusiness') }), _jsxs("span", { children: [_jsx("span", { className: "block font-medium", children: t.fields.isBusiness }), _jsx("span", { className: "block text-xs text-slate-500", children: t.fields.isBusinessHint })] })] })] }), _jsxs("section", { className: "space-y-4", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: t.sections.contact }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: t.fields.mobile, error: errors.mobile?.message, hint: t.fields.mobileHint, children: _jsx("input", { className: "field-input", inputMode: "tel", maxLength: 10, placeholder: "0788123456", ...form.register('mobile') }) }), _jsx(Field, { label: t.fields.email, error: errors.email?.message, children: _jsx("input", { className: "field-input", type: "email", maxLength: 50, ...form.register('email') }) })] }), _jsx(Field, { label: t.fields.address, error: errors.address?.message, children: _jsx("input", { className: "field-input", maxLength: 300, ...form.register('address') }) })] }), _jsxs("section", { className: "space-y-4", children: [_jsx("h3", { className: "text-sm font-semibold uppercase tracking-wide text-slate-500", children: t.sections.terms }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-3", children: [_jsx(Field, { label: t.fields.priceGroup, error: errors.priceGroup?.message, children: _jsxs("select", { className: "field-input", ...form.register('priceGroup'), children: [_jsx("option", { value: "", children: t.fields.priceGroupNone }), PRICE_GROUPS.map((group) => (_jsx("option", { value: String(group), children: t.fields.priceGroupOption(group) }, group)))] }) }), _jsx(Field, { label: t.fields.creditLimit, error: errors.creditLimit?.message, children: _jsx("input", { className: "field-input text-right font-mono", inputMode: "decimal", ...form.register('creditLimit') }) }), _jsx(Field, { label: t.fields.paymentTermDays, error: errors.paymentTermDays?.message, children: _jsx("input", { className: "field-input text-right font-mono", inputMode: "numeric", ...form.register('paymentTermDays') }) })] })] }), _jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", onClick: onClose, children: en.common.cancel }), _jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting ? en.common.saving : customer ? en.common.save : t.newCustomer })] })] }) }));
}
//# sourceMappingURL=CustomerFormDialog.js.map