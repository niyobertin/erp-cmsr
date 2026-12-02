import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { ArrowDownUp, GitBranch, KeyRound, Pencil, Plus, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatCard, } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { usePermissions, useRoles } from './api.js';
import { RoleEditor } from './RoleEditor.js';
import { roleLook } from './roleIcons.js';
import { useToast } from '../../components/ui/feedback.js';
export function RolesPage() {
    const roles = useRoles();
    const permissions = usePermissions();
    const { user } = useAuth();
    const [selection, setSelection] = useState({ mode: 'none' });
    const toast = useToast();
    const [sortDesc, setSortDesc] = useState(false);
    const editorRef = useRef(null);
    const sorted = useMemo(() => {
        const list = [...(roles.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
        return sortDesc ? list.reverse() : list;
    }, [roles.data, sortDesc]);
    const selectedRole = selection.mode === 'edit'
        ? (roles.data?.find((role) => role.id === selection.id) ?? null)
        : null;
    const usersWithRole = roles.data?.reduce((sum, role) => sum + role.userCount, 0) ?? 0;
    useEffect(() => {
        if (selection.mode !== 'none')
            editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, [selection]);
    const select = (next) => {
        setSelection(next);
    };
    return (_jsx(Can, { permission: PERMISSIONS.SETTINGS_MANAGE, fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(ShieldCheck, { className: "h-8 w-8" }), title: en.roles.title, description: en.roles.intro, actions: _jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), onClick: () => select({ mode: 'new' }), children: en.roles.newRole }) }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2 xl:grid-cols-4", children: [_jsx(StatCard, { tone: "blue", icon: _jsx(Users, { className: "h-6 w-6" }), value: roles.data?.length ?? '—', label: en.roles.stats.roles }), _jsx(StatCard, { tone: "green", icon: _jsx(Users, { className: "h-6 w-6" }), value: roles.data ? usersWithRole : '—', label: en.roles.stats.users }), _jsx(StatCard, { tone: "violet", icon: _jsx(KeyRound, { className: "h-6 w-6" }), value: permissions.data?.length ?? '—', label: en.roles.stats.permissions }), _jsx(StatCard, { tone: "blue", icon: _jsx(GitBranch, { className: "h-6 w-6" }), value: user?.branchIds.length ?? 0, label: en.roles.stats.branches })] }), _jsxs(Card, { className: "overflow-hidden p-2", children: [(roles.isLoading || permissions.isLoading) && _jsx(LoadingState, {}), (roles.isError || permissions.isError) && (_jsx("div", { className: "p-2", children: _jsx(ErrorState, { onRetry: () => void Promise.all([roles.refetch(), permissions.refetch()]) }) })), roles.data && roles.data.length === 0 && _jsx(EmptyState, { message: en.roles.empty }), sorted.length > 0 && (_jsx("div", { className: "overflow-x-auto", children: _jsxs("table", { className: "w-full min-w-[720px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: _jsxs("button", { type: "button", onClick: () => setSortDesc((value) => !value), className: "inline-flex items-center gap-1.5", "aria-label": en.roles.sortBy, children: [en.roles.columns.name, ' ', _jsx(ArrowDownUp, { className: "h-3.5 w-3.5 text-slate-400", "aria-hidden": true })] }) }), _jsx("th", { className: "px-4 py-3", children: en.roles.columns.description }), _jsx("th", { className: "px-4 py-3 text-center", children: en.roles.columns.users }), _jsx("th", { className: "px-4 py-3 text-center", children: en.roles.columns.permissions }), _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: en.roles.columns.actions })] }) }), _jsx("tbody", { children: sorted.map((role) => {
                                            const active = selection.mode === 'edit' && selection.id === role.id;
                                            const look = roleLook(role.name);
                                            const Icon = look.icon;
                                            return (_jsxs("tr", { onClick: () => select({ mode: 'edit', id: role.id }), className: clsx('cursor-pointer border-b border-slate-100 last:border-0 transition', active ? 'bg-brand-50/70' : 'hover:bg-slate-50'), children: [_jsx("td", { className: clsx('px-4 py-3', active && 'rounded-l-lg'), children: _jsxs("span", { className: "flex items-center gap-3", children: [_jsx(Icon, { className: clsx('h-5 w-5', look.className), "aria-hidden": true }), _jsx("span", { className: "font-semibold text-slate-900", children: role.name }), role.isSystem && _jsx(Badge, { children: en.roles.system })] }) }), _jsx("td", { className: "px-4 py-3 text-slate-600", children: role.description }), _jsx("td", { className: "px-4 py-3 text-center tabular-nums text-slate-700", children: role.userCount }), _jsx("td", { className: "px-4 py-3 text-center tabular-nums text-slate-700", children: role.permissions.length }), _jsx("td", { className: clsx('px-4 py-3 text-center', active && 'rounded-r-lg'), children: _jsx("button", { type: "button", onClick: (event) => {
                                                                event.stopPropagation();
                                                                select({ mode: 'edit', id: role.id });
                                                            }, "aria-label": en.roles.editRole(role.name), title: en.roles.editRole(role.name), className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600", children: _jsx(Pencil, { className: "h-4 w-4" }) }) })] }, role.id));
                                        }) })] }) }))] }), _jsxs("div", { ref: editorRef, className: "scroll-mt-24", children: [selection.mode === 'none' && sorted.length > 0 && (_jsx("p", { className: "text-center text-sm text-slate-500", children: en.roles.selectPrompt })), permissions.data && (selection.mode === 'new' || selectedRole) && (_jsx(RoleEditor, { role: selectedRole, permissions: permissions.data, onCancel: () => setSelection({ mode: 'none' }), onSaved: (saved) => {
                                toast.success(en.roles.saved);
                                setSelection({ mode: 'edit', id: saved.id });
                            } }, selectedRole?.id ?? 'new'))] })] }) }));
}
//# sourceMappingURL=RolesPage.js.map