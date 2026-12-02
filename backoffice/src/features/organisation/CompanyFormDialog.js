import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiClientError, createCompanySchema, } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useSaveCompany } from './api.js';
const toValues = (company) => ({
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
export function CompanyFormDialog({ open, company, onClose, onSaved, }) {
    return (_jsx(Drawer, { open: open, onClose: onClose, title: company ? en.org.editCompany : en.org.newCompany, children: _jsx(CompanyForm, { company: company, onCancel: onClose, onSaved: onSaved, stickyFooter: true, className: "p-5" }) }));
}
/** The company form itself, used in the dialog and in the first-run setup. */
export function CompanyForm({ company, onCancel, onSaved, submitLabel, className, stickyFooter = false, }) {
    const save = useSaveCompany();
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: zodResolver(createCompanySchema),
        values: toValues(company),
    });
    const errors = form.formState.errors;
    const onSubmit = form.handleSubmit(async (raw) => {
        // Already validated by the resolver; parsing again gives the schema's output types.
        const { tin, ...rest } = createCompanySchema.parse(raw);
        setError(null);
        try {
            onSaved(await save.mutateAsync(company ? { id: company.id, values: rest } : { values: { tin, ...rest } }));
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    });
    return (_jsxs("form", { onSubmit: onSubmit, noValidate: true, className: clsx('space-y-5', className), children: [error && _jsx(ErrorState, { message: error }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: en.org.fields.tin, required: !company, error: errors.tin?.message, hint: company ? en.org.tinLocked : en.org.fields.tinHint, children: _jsx("input", { className: "field-input font-mono", inputMode: "numeric", maxLength: 9, readOnly: Boolean(company), ...form.register('tin') }) }), _jsx(Field, { label: en.org.fields.currency, error: errors.currency?.message, children: _jsx("input", { className: "field-input uppercase", maxLength: 3, ...form.register('currency') }) }), _jsx(Field, { label: en.org.fields.legalName, required: true, error: errors.legalName?.message, children: _jsx("input", { className: "field-input", ...form.register('legalName') }) }), _jsx(Field, { label: en.org.fields.tradeName, required: true, error: errors.tradeName?.message, children: _jsx("input", { className: "field-input", ...form.register('tradeName') }) })] }), _jsxs("fieldset", { className: "space-y-3 rounded-xl border border-slate-200 p-4", children: [_jsx("legend", { className: "px-1 text-sm font-semibold text-slate-800", children: en.org.fields.address }), _jsx("p", { className: "text-xs text-slate-500", children: en.org.fields.addressHint }), [1, 2, 3].map((n) => {
                        const name = `addressLine${n}`;
                        return (_jsx(Field, { label: en.org.fields.addressLine(n), required: n === 1, error: errors[name]?.message, children: _jsx("input", { className: "field-input", ...form.register(name) }) }, n));
                    })] }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: en.org.fields.phone, error: errors.phone?.message, children: _jsx("input", { className: "field-input", type: "tel", ...form.register('phone') }) }), _jsx(Field, { label: en.org.fields.email, error: errors.email?.message, children: _jsx("input", { className: "field-input", type: "email", ...form.register('email') }) })] }), _jsxs("label", { className: "flex items-center gap-3 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", ...form.register('vatRegistered') }), en.org.fields.vatRegistered] }), _jsxs("div", { className: clsx('flex justify-end gap-3 border-t border-slate-100 pt-4', stickyFooter && 'drawer-footer'), children: [onCancel && (_jsx(Button, { variant: "secondary", onClick: onCancel, children: en.common.cancel })), _jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting
                            ? en.common.saving
                            : (submitLabel ?? (company ? en.common.save : en.org.newCompany)) })] })] }));
}
//# sourceMappingURL=CompanyFormDialog.js.map