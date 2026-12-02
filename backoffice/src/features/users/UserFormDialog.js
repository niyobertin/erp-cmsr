import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ApiClientError, USERNAME_MAX, createUserSchema, updateUserSchema, } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { en } from '../../i18n/en.js';
import { useCreateUser, useUpdateUser } from './api.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm } from '../../components/ui/feedback.js';
/** Validates with the API's own schema for the mode (create or edit) and maps issues to fields. */
function resolverFor(editing) {
    return (values) => {
        const result = (editing ? updateUserSchema : createUserSchema).safeParse(values);
        if (result.success)
            return { values, errors: {} };
        const errors = {};
        for (const issue of result.error.issues) {
            const key = issue.path[0];
            errors[key] ??= { type: issue.code, message: issue.message };
        }
        return { values: {}, errors };
    };
}
export function UserFormDialog({ open, user, options, onClose, onSaved, }) {
    const create = useCreateUser();
    const update = useUpdateUser();
    const confirm = useConfirm();
    const [error, setError] = useState(null);
    const form = useForm({
        resolver: resolverFor(Boolean(user)),
        values: {
            username: user?.username ?? '',
            fullName: user?.fullName ?? '',
            phone: user?.phone ?? '',
            email: user?.email ?? '',
            password: '',
            pin: '',
            roleId: user?.roleId ?? '',
            // Only branches that exist can be kept; assignments to missing branches are dropped on save.
            branchIds: user
                ? user.branches
                    .map((branch) => branch.id)
                    .filter((id) => options.branches.some((branch) => branch.id === id))
                : options.branches.length === 1
                    ? [options.branches[0].id]
                    : [],
            active: user?.active ?? true,
        },
    });
    const errors = form.formState.errors;
    const onSubmit = form.handleSubmit(async (raw) => {
        setError(null);
        if (user?.active && !raw.active) {
            const ok = await confirm({
                title: en.users.deactivateConfirm.title,
                message: en.users.deactivateConfirm.text(user.fullName ?? user.username),
                confirmLabel: en.users.deactivateConfirm.button,
            });
            if (!ok)
                return;
        }
        try {
            if (user) {
                onSaved(await update.mutateAsync({ id: user.id, values: updateUserSchema.parse(raw) }), false);
            }
            else {
                onSaved(await create.mutateAsync(createUserSchema.parse(raw)), true);
            }
        }
        catch (caught) {
            if (caught instanceof ApiClientError && caught.code === 'USERNAME_TAKEN')
                return form.setError('username', { message: caught.message });
            if (caught instanceof ApiClientError && caught.code === 'EMAIL_TAKEN')
                return form.setError('email', { message: caught.message });
            setError(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    });
    return (_jsx(Drawer, { open: open, onClose: onClose, title: user ? en.users.editUser : en.users.newUser, className: "max-w-2xl", children: _jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "space-y-5 p-5", children: [error && _jsx(ErrorState, { message: error }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2", children: [_jsx(Field, { label: en.users.fields.username, required: !user, error: errors.username?.message, hint: user ? en.users.usernameLocked : en.users.fields.usernameHint, children: _jsx("input", { className: "field-input font-mono", autoComplete: "off", maxLength: USERNAME_MAX, readOnly: Boolean(user), ...form.register('username') }) }), _jsx(Field, { label: en.users.fields.fullName, required: true, error: errors.fullName?.message, children: _jsx("input", { className: "field-input", autoComplete: "off", ...form.register('fullName') }) }), _jsx(Field, { label: en.users.fields.phone, error: errors.phone?.message, hint: en.users.fields.phoneHint, children: _jsx("input", { className: "field-input", type: "tel", inputMode: "tel", autoComplete: "off", maxLength: 16, ...form.register('phone') }) }), _jsx(Field, { label: en.users.fields.email, error: errors.email?.message, hint: en.users.fields.emailHint, children: _jsx("input", { className: "field-input", type: "email", autoComplete: "off", ...form.register('email') }) }), !user && (_jsxs(_Fragment, { children: [_jsx(Field, { label: en.users.fields.password, required: true, error: errors.password?.message, hint: en.users.fields.passwordHint, children: _jsx("input", { className: "field-input", type: "password", autoComplete: "new-password", ...form.register('password') }) }), _jsx(Field, { label: en.users.fields.pin, error: errors.pin?.message, hint: en.users.fields.pinHint, children: _jsx("input", { className: "field-input font-mono", type: "password", inputMode: "numeric", maxLength: 6, autoComplete: "off", ...form.register('pin') }) })] })), _jsx(Field, { label: en.users.fields.role, required: true, error: errors.roleId?.message, children: _jsx(Controller, { control: form.control, name: "roleId", render: ({ field, fieldState }) => (_jsx(SearchSelect, { value: field.value, onChange: field.onChange, onBlur: field.onBlur, invalid: Boolean(fieldState.error), placeholder: en.users.fields.chooseRole, options: options.roles.map((role) => ({
                                        value: role.id,
                                        label: role.name,
                                        tag: role.isSystem ? en.roles.system : undefined,
                                    })) })) }) })] }), _jsxs("fieldset", { children: [_jsxs("legend", { className: "mb-1.5 text-sm font-semibold text-slate-800", children: [en.users.fields.branches, " ", _jsx("span", { className: "text-red-500", children: "*" })] }), _jsx("p", { className: "mb-2 text-xs text-slate-500", children: en.users.fields.branchesHint }), options.branches.length === 0 ? (_jsx("p", { className: "rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-800", children: en.users.noBranches })) : (_jsx(Controller, { control: form.control, name: "branchIds", render: ({ field }) => (_jsx("div", { className: "grid gap-2 sm:grid-cols-2", children: options.branches.map((branch) => {
                                    const checked = field.value.includes(branch.id);
                                    return (_jsxs("label", { className: clsx('flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition', checked
                                            ? 'border-brand-300 bg-brand-50/60'
                                            : 'border-slate-200 hover:bg-slate-50'), children: [_jsx("input", { type: "checkbox", className: "h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", checked: checked, onChange: (event) => field.onChange(event.target.checked
                                                    ? [...field.value, branch.id]
                                                    : field.value.filter((id) => id !== branch.id)) }), _jsx("code", { className: "rounded bg-slate-100 px-1.5 text-slate-600", children: branch.bhfId }), _jsxs("span", { className: "min-w-0 flex-1", children: [_jsx("span", { className: "block truncate font-medium text-slate-800", children: branch.name }), _jsx("span", { className: "block truncate text-xs text-slate-500", children: branch.companyName })] })] }, branch.id));
                                }) })) })), errors.branchIds?.message && (_jsx("span", { className: "mt-1 block text-xs text-red-600", children: errors.branchIds.message }))] }), user && (_jsxs("label", { className: "flex items-start gap-3 text-sm text-slate-700", children: [_jsx("input", { type: "checkbox", className: "mt-0.5 h-[18px] w-[18px] rounded border-slate-300 accent-brand-600", ...form.register('active') }), _jsxs("span", { children: [_jsx("span", { className: "block font-medium", children: en.users.fields.active }), _jsx("span", { className: "block text-xs text-slate-500", children: en.users.fields.activeHint })] })] })), _jsxs("div", { className: "drawer-footer flex justify-end gap-3 border-t border-slate-100", children: [_jsx(Button, { variant: "secondary", onClick: onClose, children: en.common.cancel }), _jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting
                                ? en.common.saving
                                : user
                                    ? en.common.save
                                    : en.users.newUser })] })] }) }));
}
//# sourceMappingURL=UserFormDialog.js.map