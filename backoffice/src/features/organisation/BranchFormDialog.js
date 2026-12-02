import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiClientError, createBranchSchema, } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useSaveBranch } from './api.js';
import { useConfirm } from '../../components/ui/feedback.js';
const toValues = (branch, firstBranch) => ({
    bhfId: branch?.bhfId ?? (firstBranch ? '00' : ''),
    name: branch?.name ?? (firstBranch ? en.branches.hq : ''),
    province: branch?.province ?? '',
    district: branch?.district ?? '',
    sector: branch?.sector ?? '',
    location: branch?.location ?? '',
    managerName: branch?.managerName ?? '',
    managerTel: branch?.managerTel ?? '',
    managerEmail: branch?.managerEmail ?? '',
    topMessage: branch?.topMessage ?? '',
    bottomMessage: branch?.bottomMessage ?? '',
    active: branch?.active ?? true,
});
export function BranchFormDialog({ open, companyId, branch, firstBranch, onClose, onSaved, }) {
    return (_jsx(Drawer, { open: open, onClose: onClose, title: branch ? en.branches.editBranch : en.branches.newBranch, children: _jsx(BranchForm, { companyId: companyId, branch: branch, firstBranch: firstBranch, onCancel: onClose, onSaved: onSaved, stickyFooter: true, className: "p-5" }) }));
}
/** The branch form itself, used in the dialog and in the first-run setup. */
export function BranchForm({ companyId, branch, firstBranch, onCancel, onSaved, submitLabel, className, stickyFooter = false, }) {
    const save = useSaveBranch(companyId);
    const confirm = useConfirm();
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: zodResolver(createBranchSchema),
        values: toValues(branch, firstBranch),
    });
    const errors = form.formState.errors;
    const onSubmit = form.handleSubmit(async (raw) => {
        // Already validated by the resolver; parsing again gives the schema's output types.
        const { bhfId, ...rest } = createBranchSchema.parse(raw);
        setError(null);
        if (branch?.active && rest.active === false) {
            const ok = await confirm({
                title: en.branches.deactivateConfirm.title,
                message: en.branches.deactivateConfirm.text(branch.name),
                confirmLabel: en.branches.deactivateConfirm.button,
            });
            if (!ok)
                return;
        }
        try {
            onSaved(await save.mutateAsync(branch ? { id: branch.id, values: rest } : { values: { bhfId, ...rest } }));
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    });
    const text = (key, type = 'text') => (_jsx(Field, { label: en.branches.fields[key], error: errors[key]?.message, children: _jsx("input", { className: "field-input", type: type, ...form.register(key) }) }));
    return (_jsxs("form", { onSubmit: onSubmit, noValidate: true, className: clsx('space-y-5', className), children: [error && _jsx(ErrorState, { message: error }), firstBranch && !branch && (_jsx("p", { className: "rounded-lg bg-brand-50 px-3 py-2.5 text-sm text-brand-800", children: en.branches.hqFirst })), _jsxs("div", { className: "grid gap-4 sm:grid-cols-[180px_1fr]", children: [_jsx(Field, { label: en.branches.fields.bhfId, required: !branch, error: errors.bhfId?.message, hint: branch ? en.branches.bhfLocked : en.branches.fields.bhfIdHint, children: _jsx("input", { className: "field-input font-mono", inputMode: "numeric", maxLength: 2, readOnly: Boolean(branch) || firstBranch, ...form.register('bhfId') }) }), _jsx(Field, { label: en.branches.fields.name, required: true, error: errors.name?.message, children: _jsx("input", { className: "field-input", ...form.register('name') }) })] }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [text('province'), text('district'), text('sector'), text('location'), text('managerName'), text('managerTel', 'tel'), text('managerEmail', 'email')] }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: en.branches.fields.topMessage, error: errors.topMessage?.message, hint: en.branches.fields.messageHint, children: _jsx("input", { className: "field-input", maxLength: 20, ...form.register('topMessage') }) }), _jsx(Field, { label: en.branches.fields.bottomMessage, error: errors.bottomMessage?.message, hint: en.branches.fields.messageHint, children: _jsx("input", { className: "field-input", maxLength: 20, ...form.register('bottomMessage') }) })] }), branch && !branch.isHq && (_jsxs("label", { className: "flex items-center gap-3 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", ...form.register('active') }), en.branches.fields.active] })), _jsxs("div", { className: clsx('flex justify-end gap-3 border-t border-slate-100 pt-4', stickyFooter && 'drawer-footer'), children: [onCancel && (_jsx(Button, { variant: "secondary", onClick: onCancel, children: en.common.cancel })), _jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting
                            ? en.common.saving
                            : (submitLabel ?? (branch ? en.common.save : en.branches.newBranch)) })] })] }));
}
//# sourceMappingURL=BranchFormDialog.js.map