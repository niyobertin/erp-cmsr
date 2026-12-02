import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Info, KeyRound, Lock, Pencil, Plus, Search, ShieldCheck, UserCheck, UserX, Users, Hash, } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatCard, } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useUserOptions, useUsers } from './api.js';
import { PinDialog, ResetPasswordDialog } from './CredentialDialogs.js';
import { UserFormDialog } from './UserFormDialog.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
const PAGE_SIZE = 25;
/** Debounces the search box so typing does not fire a request per key. */
function useDebounced(value, ms = 300) {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(value), ms);
        return () => clearTimeout(timer);
    }, [value, ms]);
    return debounced;
}
function initials(user) {
    const source = user.fullName ?? user.username;
    return source
        .split(/[\s._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0].toUpperCase())
        .join('');
}
export function UsersPage() {
    const { user: me } = useAuth();
    const canManage = usePermission(PERMISSIONS.USERS_MANAGE);
    const [search, setSearch] = useState('');
    const [roleId, setRoleId] = useState('');
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    // The last opened dialog stays mounted while it animates out; `seq` gives each opening fresh form state.
    const [dialog, setDialogState] = useState({ kind: 'none' });
    const [dialogOpen, setDialogOpen] = useState(false);
    const setDialog = (next) => {
        setDialogState({ ...next, seq: (dialog.seq ?? 0) + 1 });
        setDialogOpen(true);
    };
    const toast = useToast();
    const debouncedSearch = useDebounced(search);
    useEffect(() => setPage(1), [debouncedSearch, roleId, status]);
    const users = useUsers({
        page,
        pageSize: PAGE_SIZE,
        q: debouncedSearch || undefined,
        roleId: roleId || undefined,
        status: status || undefined,
    });
    const options = useUserOptions();
    // Stat cards count across all users, independent of the table filters.
    const all = useUsers({ pageSize: 1 });
    const active = useUsers({ pageSize: 1, status: 'active' });
    const locked = useUsers({ pageSize: 1, status: 'locked' });
    const inactive = useUsers({ pageSize: 1, status: 'inactive' });
    const close = () => setDialogOpen(false);
    const done = (message) => {
        close();
        toast.success(message);
    };
    const total = users.data?.total ?? 0;
    const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
    const to = Math.min(page * PAGE_SIZE, total);
    return (_jsx(Can, { permission: [PERMISSIONS.USERS_MANAGE, PERMISSIONS.AUDIT_VIEW], fallback: _jsx(ErrorState, { message: en.common.forbidden }), children: _jsxs("div", { className: "space-y-6", children: [_jsx(PageHeader, { icon: _jsx(Users, { className: "h-8 w-8" }), title: en.users.title, description: en.users.intro, actions: canManage && (_jsx(Button, { size: "lg", icon: _jsx(Plus, { className: "h-5 w-5" }), disabled: !options.data, onClick: () => setDialog({ kind: 'form', user: null }), children: en.users.newUser })) }), _jsxs("div", { className: "grid gap-4 sm:grid-cols-2 xl:grid-cols-4", children: [_jsx(StatCard, { tone: "blue", icon: _jsx(Users, { className: "h-6 w-6" }), value: all.data?.total ?? '—', label: en.users.stats.total }), _jsx(StatCard, { tone: "green", icon: _jsx(UserCheck, { className: "h-6 w-6" }), value: active.data?.total ?? '—', label: en.users.stats.active }), _jsx(StatCard, { tone: "amber", icon: _jsx(Lock, { className: "h-6 w-6" }), value: locked.data?.total ?? '—', label: en.users.stats.locked }), _jsx(StatCard, { tone: "slate", icon: _jsx(UserX, { className: "h-6 w-6" }), value: inactive.data?.total ?? '—', label: en.users.stats.inactive })] }), !canManage && _jsx("p", { className: "text-sm text-slate-500", children: en.common.readOnly }), _jsxs(Card, { className: "overflow-hidden", children: [_jsxs("div", { className: "flex flex-wrap items-center gap-3 border-b border-slate-100 p-4", children: [_jsxs("label", { className: "relative min-w-[220px] flex-1", children: [_jsx("span", { className: "sr-only", children: en.users.search }), _jsx(Search, { className: "pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", "aria-hidden": true }), _jsx("input", { className: "field-input pl-9", placeholder: en.users.search, value: search, onChange: (event) => setSearch(event.target.value) })] }), _jsx(SearchSelect, { className: "w-52", "aria-label": en.users.columns.role, value: roleId, onChange: setRoleId, options: [
                                        { value: '', label: en.users.allRoles },
                                        ...(options.data?.roles.map((role) => ({ value: role.id, label: role.name })) ??
                                            []),
                                    ] }), _jsx(SearchSelect, { className: "w-44", "aria-label": en.users.columns.status, value: status, onChange: (next) => setStatus(next), options: [
                                        { value: '', label: en.users.allStatuses },
                                        ...['active', 'inactive', 'locked'].map((value) => ({
                                            value,
                                            label: en.users.statuses[value] ?? value,
                                        })),
                                    ] })] }), _jsxs("div", { className: "p-2", children: [users.isLoading && _jsx(LoadingState, {}), users.isError && (_jsx(ErrorState, { message: users.error.message, onRetry: () => void users.refetch() })), users.data?.data.length === 0 && _jsx(EmptyState, { message: en.users.empty }), users.data && users.data.data.length > 0 && (_jsx("div", { className: clsx('overflow-x-auto transition-opacity', users.isPlaceholderData && 'opacity-60'), children: _jsxs("table", { className: "w-full min-w-[960px] text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-4 py-3", children: en.users.columns.user }), _jsx("th", { className: "px-4 py-3", children: en.users.columns.role }), _jsx("th", { className: "px-4 py-3", children: en.users.columns.branches }), _jsx("th", { className: "px-4 py-3", children: en.users.columns.status }), _jsx("th", { className: "px-4 py-3", children: en.users.columns.rra }), _jsx("th", { className: "px-4 py-3", children: en.users.columns.lastLogin }), _jsx("th", { className: "rounded-r-lg px-4 py-3 text-center", children: en.users.columns.actions })] }) }), _jsx("tbody", { children: users.data.data.map((user) => (_jsxs("tr", { className: clsx('border-b border-slate-100 last:border-0', !user.active && 'text-slate-400'), children: [_jsx("td", { className: "px-4 py-3", children: _jsxs("span", { className: "flex items-center gap-3", children: [_jsx("span", { className: clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold', user.active
                                                                            ? 'bg-brand-50 text-brand-700'
                                                                            : 'bg-slate-100 text-slate-400'), "aria-hidden": true, children: initials(user) }), _jsxs("span", { className: "min-w-0", children: [_jsxs("span", { className: "flex items-center gap-2", children: [_jsx("span", { className: clsx('truncate font-semibold', user.active ? 'text-slate-900' : 'text-slate-500'), children: user.fullName ?? user.username }), user.id === me?.id && _jsx(Badge, { children: en.users.you })] }), _jsx("span", { className: "block truncate font-mono text-xs text-slate-500", children: user.username })] })] }) }), _jsxs("td", { className: "px-4 py-3", children: [_jsxs("span", { className: "inline-flex items-center gap-1.5", children: [_jsx(ShieldCheck, { className: "h-4 w-4 text-slate-400", "aria-hidden": true }), user.roleName ?? (_jsx("span", { className: "text-slate-400", children: en.users.noRole }))] }), user.hasPin && (_jsxs("span", { className: "ml-2 inline-flex items-center gap-0.5 text-xs text-slate-500", title: en.users.pin, children: [_jsx(Hash, { className: "h-3 w-3", "aria-hidden": true }), " ", en.users.pin] }))] }), _jsx("td", { className: "px-4 py-3", children: _jsx("span", { className: "flex flex-wrap gap-1", children: user.branches.map((branch) => (_jsx(Badge, { tone: "slate", children: branch.name
                                                                        ? `${branch.bhfId} · ${branch.name}`
                                                                        : en.branch.name(branch.id) }, branch.id))) }) }), _jsxs("td", { className: "px-4 py-3", children: [user.lockedUntil ? (_jsx(Badge, { tone: "amber", children: en.users.statuses.locked })) : (_jsx(Badge, { tone: user.active ? 'green' : 'slate', children: user.active ? en.users.statuses.active : en.users.statuses.inactive })), user.mustChangePassword && (_jsx("span", { className: "mt-1 block text-xs text-amber-700", children: en.users.mustChange }))] }), _jsx("td", { className: "px-4 py-3", children: _jsx(RraSyncBadge, { user: user }) }), _jsx("td", { className: "px-4 py-3 text-slate-600", children: user.lastLoginAt
                                                                ? new Date(user.lastLoginAt).toLocaleString()
                                                                : en.users.never }), _jsx("td", { className: "px-4 py-3", children: canManage && (_jsxs("span", { className: "flex justify-center gap-1.5", children: [_jsx(RowAction, { label: `${en.users.actions.edit}: ${user.username}`, onClick: () => setDialog({ kind: 'form', user }), children: _jsx(Pencil, { className: "h-4 w-4" }) }), _jsx(RowAction, { label: `${en.users.actions.password}: ${user.username}`, onClick: () => setDialog({ kind: 'password', user }), children: _jsx(KeyRound, { className: "h-4 w-4" }) }), _jsx(RowAction, { label: `${en.users.actions.pin}: ${user.username}`, onClick: () => setDialog({ kind: 'pin', user }), children: _jsx(Hash, { className: "h-4 w-4" }) })] })) })] }, user.id))) })] }) }))] }), total > 0 && (_jsxs("div", { className: "flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600", children: [_jsx("span", { children: en.users.page(from, to, total) }), _jsxs("span", { className: "flex gap-1.5", children: [_jsx(RowAction, { label: en.users.previous, disabled: page === 1, onClick: () => setPage((value) => value - 1), children: _jsx(ChevronLeft, { className: "h-4 w-4" }) }), _jsx(RowAction, { label: en.users.next, disabled: to >= total, onClick: () => setPage((value) => value + 1), children: _jsx(ChevronRight, { className: "h-4 w-4" }) })] })] }))] }), _jsxs("p", { className: "flex items-center gap-2 text-xs text-slate-500", children: [_jsx(Info, { className: "h-3.5 w-3.5", "aria-hidden": true }), " ", en.users.rraNote] }), dialog.kind === 'form' && options.data && (_jsx(UserFormDialog, { open: dialogOpen, user: dialog.user, options: options.data, onClose: close, onSaved: (saved, created) => done(created
                        ? en.users.created(saved.fullName ?? saved.username)
                        : en.users.saved(saved.fullName ?? saved.username)) }, dialog.seq)), dialog.kind === 'password' && (_jsx(ResetPasswordDialog, { open: dialogOpen, user: dialog.user, onClose: close, onDone: done }, dialog.seq)), dialog.kind === 'pin' && (_jsx(PinDialog, { open: dialogOpen, user: dialog.user, onClose: close, onDone: done }, dialog.seq))] }) }));
}
const RRA_TONES = {
    SYNCED: 'green',
    PENDING: 'amber',
    FAILED: 'red',
    NOT_SYNCED: 'slate',
};
function RraSyncBadge({ user }) {
    const hint = user.rraSync === 'SYNCED'
        ? en.users.rraSyncHint.SYNCED(user.syncedToRraAt ? new Date(user.syncedToRraAt).toLocaleString() : '—')
        : en.users.rraSyncHint[user.rraSync];
    return (_jsx("span", { title: hint, className: "inline-flex whitespace-nowrap", children: _jsx(Badge, { tone: RRA_TONES[user.rraSync], children: en.users.rraSync[user.rraSync] }) }));
}
function RowAction({ label, onClick, disabled, children, }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, disabled: disabled, onClick: onClick, className: "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40", children: children }));
}
//# sourceMappingURL=UsersPage.js.map