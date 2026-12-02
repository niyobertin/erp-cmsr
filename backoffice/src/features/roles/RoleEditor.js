import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { zodResolver } from '@hookform/resolvers/zod';
import clsx from 'clsx';
import { History, Lock, Save } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { ADMIN_ROLE_NAME, ApiClientError, PERMISSIONS, createRoleSchema, } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useSaveRole } from './api.js';
import { AREA_ICONS } from './areaIcons.js';
import { roleLook } from './roleIcons.js';
/** Area list on the left (jumps to the area) and a grid of area cards with checkboxes. */
function PermissionMatrix({ permissions, value, onChange, disabled, }) {
    const groups = useMemo(() => {
        const byArea = new Map();
        for (const permission of permissions)
            byArea.set(permission.area, [...(byArea.get(permission.area) ?? []), permission]);
        return [...byArea.entries()];
    }, [permissions]);
    const [activeArea, setActiveArea] = useState(groups[0]?.[0] ?? '');
    const cardRefs = useRef(new Map());
    const selected = new Set(value);
    const toggle = (code, checked) => {
        const next = new Set(selected);
        if (checked)
            next.add(code);
        else
            next.delete(code);
        onChange([...next].sort());
    };
    const jumpTo = (area) => {
        setActiveArea(area);
        const card = cardRefs.current.get(area);
        card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        card?.querySelector('input')?.focus({ preventScroll: true });
    };
    return (_jsxs("div", { className: "grid gap-4 lg:grid-cols-[220px_1fr]", children: [_jsx("nav", { "aria-label": en.roles.matrix, className: "hidden h-fit rounded-xl border border-slate-200 bg-slate-50/60 p-1.5 lg:block", children: groups.map(([area, items]) => {
                    const Icon = AREA_ICONS[area] ?? Lock;
                    const count = items.filter((item) => selected.has(item.code)).length;
                    return (_jsxs("button", { type: "button", onClick: () => jumpTo(area), className: clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition', activeArea === area
                            ? 'bg-brand-50 text-brand-700'
                            : 'text-slate-700 hover:bg-white'), children: [_jsx(Icon, { className: "h-[18px] w-[18px]", "aria-hidden": true }), _jsx("span", { className: "flex-1", children: en.roles.areas[area] ?? area }), count > 0 && (_jsx("span", { className: "rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white", children: count }))] }, area));
                }) }), _jsx("div", { className: "grid content-start gap-4 sm:grid-cols-2", children: groups.map(([area, items]) => {
                    const Icon = AREA_ICONS[area] ?? Lock;
                    return (_jsxs("fieldset", { ref: (node) => {
                            if (node)
                                cardRefs.current.set(area, node);
                        }, onFocus: () => setActiveArea(area), className: clsx('rounded-xl border bg-white p-4 transition', activeArea === area ? 'border-brand-200 ring-4 ring-brand-50' : 'border-slate-200'), children: [_jsx("legend", { className: "sr-only", children: en.roles.areas[area] ?? area }), _jsxs("p", { className: "mb-3 flex items-center gap-2.5 text-[14px] font-semibold text-slate-900", children: [_jsx(Icon, { className: "h-5 w-5 text-slate-600", "aria-hidden": true }), en.roles.areas[area] ?? area] }), _jsx("div", { className: "space-y-2.5", children: items.map((permission) => (_jsxs("label", { className: clsx('flex items-center gap-3 text-sm', disabled ? 'cursor-not-allowed' : 'cursor-pointer'), children: [_jsx("input", { type: "checkbox", className: "h-[18px] w-[18px] shrink-0 rounded border-slate-300 accent-brand-600", checked: selected.has(permission.code), disabled: disabled, onChange: (event) => toggle(permission.code, event.target.checked) }), _jsx("span", { className: "flex-1 text-slate-700", children: permission.description }), _jsx("code", { className: "hidden rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-500 xl:inline", children: permission.code })] }, permission.code))) })] }, area));
                }) })] }));
}
export function RoleEditor({ role, permissions, onSaved, onCancel }) {
    const save = useSaveRole();
    const [error, setError] = useState(null);
    const locked = role?.name === ADMIN_ROLE_NAME;
    const nameLocked = Boolean(role?.isSystem);
    const look = roleLook(role?.name ?? '');
    const RoleIcon = look.icon;
    const form = useForm({
        resolver: zodResolver(createRoleSchema),
        values: {
            name: role?.name ?? '',
            description: role?.description ?? '',
            permissions: (role?.permissions ?? []),
        },
    });
    const granted = form.watch('permissions').length;
    const onSubmit = form.handleSubmit(async (values) => {
        setError(null);
        try {
            const payload = nameLocked
                ? { description: values.description, permissions: values.permissions }
                : values;
            onSaved(await save.mutateAsync({ id: role?.id, values: payload }));
        }
        catch (caught) {
            setError(caught instanceof ApiClientError ? caught.message : en.common.error);
        }
    });
    return (_jsx(Card, { children: _jsxs("form", { onSubmit: onSubmit, noValidate: true, className: "space-y-6 p-6", children: [_jsxs("div", { className: "flex flex-wrap items-center justify-between gap-3", children: [_jsxs("div", { className: "flex items-center gap-3", children: [_jsx(RoleIcon, { className: clsx('h-7 w-7', look.className), "aria-hidden": true }), _jsx("h2", { className: "text-xl font-bold text-slate-900", children: role ? role.name : en.roles.newRole }), _jsx(Badge, { children: role ? en.roles.selected : en.roles.newBadge })] }), role && (_jsx(Can, { permission: PERMISSIONS.AUDIT_VIEW, children: _jsxs(Link, { to: `/audit-logs?entity=Role&entityId=${role.id}`, className: "inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-brand-600 hover:bg-brand-50", children: [_jsx(History, { className: "h-4 w-4", "aria-hidden": true }), " ", en.roles.auditTrail] }) }))] }), locked && (_jsxs("p", { className: "flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800", children: [_jsx(Lock, { className: "h-4 w-4", "aria-hidden": true }), " ", en.roles.adminLocked] })), _jsxs("div", { className: "grid gap-5 md:grid-cols-2", children: [_jsxs("label", { className: "block", children: [_jsxs("span", { className: "mb-1.5 block text-sm font-semibold text-slate-800", children: [en.roles.name, " ", !nameLocked && _jsx("span", { className: "text-red-500", children: "*" })] }), _jsx("input", { className: "field-input", disabled: nameLocked, title: nameLocked ? en.roles.systemNameLocked : undefined, ...form.register('name') }), form.formState.errors.name && (_jsx("span", { className: "mt-1 block text-xs text-red-600", children: form.formState.errors.name.message }))] }), _jsxs("label", { className: "block", children: [_jsx("span", { className: "mb-1.5 block text-sm font-semibold text-slate-800", children: en.roles.description }), _jsx("input", { className: "field-input", disabled: locked, ...form.register('description') })] })] }), _jsxs("div", { children: [_jsxs("div", { className: "mb-3 flex items-baseline justify-between", children: [_jsx("h3", { className: "text-base font-semibold text-slate-900", children: en.roles.matrix }), _jsx("span", { className: "text-sm text-slate-500", children: en.roles.granted(granted, permissions.length) })] }), _jsx(Controller, { control: form.control, name: "permissions", render: ({ field }) => (_jsx(PermissionMatrix, { permissions: permissions, value: field.value, onChange: field.onChange, disabled: locked })) })] }), error && (_jsx("p", { role: "alert", className: "rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700", children: error })), _jsxs("div", { className: "flex justify-end gap-3 border-t border-slate-100 pt-5", children: [_jsx(Button, { variant: "secondary", onClick: onCancel, children: en.common.cancel }), !locked && (_jsx(Button, { type: "submit", disabled: form.formState.isSubmitting, icon: _jsx(Save, { className: "h-4 w-4" }), children: form.formState.isSubmitting
                                ? en.common.saving
                                : role
                                    ? en.common.save
                                    : en.common.create }))] })] }) }));
}
//# sourceMappingURL=RoleEditor.js.map