import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar.js';
import { Topbar } from './Topbar.js';
const COLLAPSE_KEY = 'cmsr.sidebarCollapsed';
/** The one layout every back-office page renders inside: sidebar + top bar + page. */
export function AppShell() {
    const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
    const [mobileOpen, setMobileOpen] = useState(false);
    const { pathname } = useLocation();
    const flush = pathname === '/sales/pos' || pathname === '/sales/training';
    useEffect(() => localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'), [collapsed]);
    useEffect(() => setMobileOpen(false), [pathname]);
    const toggleMenu = () => {
        if (window.matchMedia('(min-width: 1024px)').matches)
            setCollapsed((value) => !value);
        else
            setMobileOpen((value) => !value);
    };
    return (_jsxs("div", { className: "flex h-screen overflow-hidden bg-canvas", children: [_jsx("div", { className: "hidden h-full shrink-0 lg:block", children: _jsx(Sidebar, { collapsed: collapsed, onToggle: () => setCollapsed((value) => !value) }) }), _jsxs("div", { className: clsx('fixed inset-0 z-40 lg:hidden', mobileOpen ? 'pointer-events-auto' : 'pointer-events-none'), children: [_jsx("div", { className: clsx('absolute inset-0 bg-slate-950/50 transition-opacity', mobileOpen ? 'opacity-100' : 'opacity-0'), onClick: () => setMobileOpen(false), "aria-hidden": true }), _jsx("div", { className: clsx('absolute inset-y-0 left-0 transition-transform', mobileOpen ? 'translate-x-0' : '-translate-x-full'), children: _jsx(Sidebar, { collapsed: false, onToggle: () => setMobileOpen(false) }) })] }), _jsxs("div", { className: "flex min-h-0 min-w-0 flex-1 flex-col", children: [_jsx(Topbar, { onMenu: toggleMenu }), flush ? (
                    // The POS (CMSR-49) fills the content area edge to edge and scrolls inside its own panels.
                    _jsx("main", { className: "relative min-h-0 flex-1 overflow-hidden", children: _jsx(Outlet, {}) })) : (_jsx("main", { className: "relative min-h-0 flex-1 overflow-y-auto", children: _jsx("div", { className: "mx-auto w-full max-w-[1400px] p-4 sm:p-6 lg:p-8", children: _jsx(Outlet, {}) }) }))] })] }));
}
//# sourceMappingURL=AppShell.js.map