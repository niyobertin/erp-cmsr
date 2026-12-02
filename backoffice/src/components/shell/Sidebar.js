import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { Building2, Check, ChevronDown, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth.js';
import { en } from '../../i18n/en.js';
import { Popover } from '../ui/Popover.js';
import { Logo } from './Logo.js';
import { OutboxBadge } from './OutboxBadge.js';
import { NoticesNavBadge } from './NoticesNavBadge.js';
import { NAVIGATION, visibleNavigation } from './navigation.js';
function containsPath(item, pathname) {
    if (item.to && (item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)))
        return true;
    return item.children?.some((child) => containsPath(child, pathname)) ?? false;
}
function SoonTag() {
    return (_jsx("span", { className: "rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300", children: en.nav.soon }));
}
const rowBase = 'group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition';
function NavRow({ item, collapsed, nested = false, }) {
    const Icon = item.icon;
    const icon = (_jsx(Icon, { className: clsx('shrink-0', nested ? 'h-[18px] w-[18px]' : 'h-5 w-5'), "aria-hidden": true }));
    if (item.soon || !item.to) {
        return (_jsxs("span", { className: clsx(rowBase, 'cursor-default text-slate-400', collapsed && 'justify-center px-0'), title: collapsed ? `${item.label} · ${en.nav.soon}` : undefined, "aria-disabled": "true", children: [icon, !collapsed && (_jsxs(_Fragment, { children: [_jsx("span", { className: "flex-1 truncate text-left", children: item.label }), _jsx(SoonTag, {})] }))] }));
    }
    return (_jsxs(NavLink, { to: item.to, end: item.to === '/', title: collapsed ? item.label : undefined, className: ({ isActive }) => clsx(rowBase, collapsed && 'justify-center px-0', isActive
            ? 'bg-gradient-to-r from-brand-600 to-brand-500 text-white shadow-lg shadow-brand-900/40'
            : 'text-slate-300 hover:bg-white/5 hover:text-white'), children: [icon, !collapsed && _jsx("span", { className: "flex-1 truncate", children: item.label }), item.badge === 'outbox' && _jsx(OutboxBadge, { collapsed: collapsed }), item.badge === 'notices' && _jsx(NoticesNavBadge, { collapsed: collapsed })] }));
}
function NavGroup({ item, collapsed }) {
    const { pathname } = useLocation();
    const active = containsPath(item, pathname);
    const [open, setOpen] = useState(active);
    useEffect(() => {
        if (active)
            setOpen(true);
    }, [active]);
    const Icon = item.icon;
    if (collapsed) {
        // Collapsed rail: show the children's icons directly.
        return (_jsx(_Fragment, { children: item.children?.map((child) => (_jsx(NavRow, { item: child, collapsed: true }, child.label))) }));
    }
    return (_jsxs("div", { className: clsx('rounded-xl', open && active && 'bg-white/[0.04]'), children: [_jsxs("button", { type: "button", onClick: () => setOpen((value) => !value), "aria-expanded": open, className: clsx(rowBase, active ? 'text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'), children: [_jsx(Icon, { className: "h-5 w-5 shrink-0", "aria-hidden": true }), _jsx("span", { className: "flex-1 truncate text-left", children: item.label }), _jsx(ChevronDown, { className: clsx('h-4 w-4 transition-transform', open && 'rotate-180'), "aria-hidden": true })] }), open && (_jsx("div", { className: "relative ml-[22px] space-y-1 border-l border-white/10 py-1 pl-3 pr-1", children: item.children?.map((child) => (_jsx(NavRow, { item: child, collapsed: false, nested: true }, child.label))) }))] }));
}
function BranchCard({ collapsed }) {
    const { user, activeBranchId, setActiveBranchId } = useAuth();
    const branches = user?.branchIds ?? [];
    const names = new Map((user?.branches ?? []).map((branch) => [branch.id, branch]));
    const label = (id) => {
        const branch = names.get(id);
        return branch?.name
            ? `${branch.name}${branch.bhfId ? ` · ${branch.bhfId}` : ''}`
            : en.branch.name(id);
    };
    const current = activeBranchId ? label(activeBranchId) : en.branch.none;
    const face = (_jsxs(_Fragment, { children: [_jsx("span", { className: "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-slate-200", children: _jsx(Building2, { className: "h-5 w-5", "aria-hidden": true }) }), !collapsed && (_jsxs("span", { className: "min-w-0 flex-1 text-left", children: [_jsx("span", { className: "block truncate text-sm font-semibold text-white", children: current }), _jsx("span", { className: "block truncate text-xs text-slate-400", children: en.branch.count(branches.length) })] }))] }));
    if (branches.length <= 1) {
        return (_jsx("div", { className: clsx('flex items-center gap-3 rounded-xl border border-white/10 bg-navy-900/80 p-3', collapsed && 'justify-center p-2'), children: face }));
    }
    return (_jsx(Popover, { align: "left", className: "bottom-full mb-2 w-64 p-1.5", trigger: ({ open, toggle }) => (_jsxs("button", { type: "button", onClick: toggle, "aria-expanded": open, "aria-label": en.branch.switch, className: clsx('flex w-full items-center gap-3 rounded-xl border border-white/10 bg-navy-900/80 p-3 transition hover:border-white/20', collapsed && 'justify-center p-2'), children: [face, !collapsed && _jsx(ChevronDown, { className: "h-4 w-4 text-slate-400", "aria-hidden": true })] })), children: (close) => (_jsxs("div", { role: "listbox", "aria-label": en.branch.switch, children: [_jsx("p", { className: "px-2.5 pb-1 pt-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500", children: en.branch.switch }), branches.map((id) => (_jsxs("button", { type: "button", role: "option", "aria-selected": id === activeBranchId, onClick: () => {
                        setActiveBranchId(id);
                        close();
                    }, className: "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-slate-700 hover:bg-slate-100", children: [_jsx(Building2, { className: "h-4 w-4 text-slate-400", "aria-hidden": true }), _jsx("span", { className: "flex-1 truncate", children: label(id) }), id === activeBranchId && _jsx(Check, { className: "h-4 w-4 text-brand-600", "aria-hidden": true })] }, id)))] })) }));
}
/** Dark sidebar shared by every page. */
export function Sidebar({ collapsed, onToggle }) {
    const { user } = useAuth();
    const items = useMemo(() => visibleNavigation(NAVIGATION, new Set(user?.permissions ?? [])), [user?.permissions]);
    return (_jsxs("aside", { className: clsx('relative flex h-full flex-col overflow-hidden bg-gradient-to-b from-navy-800 via-navy-900 to-navy-950 text-white transition-[width] duration-200', collapsed ? 'w-[84px]' : 'w-[284px]'), children: [_jsxs("div", { className: clsx('flex h-[72px] shrink-0 items-center', collapsed ? 'justify-center' : 'justify-between px-6'), children: [_jsx(Logo, { showName: !collapsed }), !collapsed && (_jsx("button", { type: "button", onClick: onToggle, "aria-label": en.nav.collapse, className: "hidden rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white lg:block", children: _jsx(ChevronsLeft, { className: "h-5 w-5" }) }))] }), _jsxs("nav", { "aria-label": en.nav.main, className: clsx('relative z-10 flex-1 space-y-1 overflow-y-auto py-4', collapsed ? 'px-3' : 'px-4'), children: [items.map((item) => item.children ? (_jsx(NavGroup, { item: item, collapsed: collapsed }, item.label)) : (_jsx(NavRow, { item: item, collapsed: collapsed }, item.label))), collapsed && (_jsx("button", { type: "button", onClick: onToggle, "aria-label": en.nav.expand, className: "mt-4 flex w-full justify-center rounded-xl py-2.5 text-slate-400 hover:bg-white/5 hover:text-white", children: _jsx(ChevronsRight, { className: "h-5 w-5" }) }))] }), _jsxs("svg", { className: "pointer-events-none absolute bottom-0 left-0 w-full text-brand-500", viewBox: "0 0 284 180", preserveAspectRatio: "none", "aria-hidden": true, children: [_jsx("path", { d: "M0 70c40-30 80-34 120-10s90 30 164-24v144H0Z", fill: "currentColor", opacity: ".10" }), _jsx("path", { d: "M0 110c50-26 96-22 140 0s92 18 144-14v84H0Z", fill: "currentColor", opacity: ".10" })] }), _jsx("div", { className: clsx('relative z-10 shrink-0 pb-5 pt-3', collapsed ? 'px-3' : 'px-4'), children: _jsx(BranchCard, { collapsed: collapsed }) })] }));
}
//# sourceMappingURL=Sidebar.js.map