import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { ChevronDown, CircleHelp, Info, Keyboard, LogOut, Menu, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../features/auth/useAuth.js';
import { useHealth } from '../../features/status/useHealth.js';
import { en } from '../../i18n/en.js';
import { Button, IconButton } from '../ui/Button.js';
import { Dialog, Popover } from '../ui/Popover.js';
import { CommandPalette } from './CommandPalette.js';
import { Logo } from './Logo.js';
import { NoticesBell } from './NoticesBell.js';
import { VsdcStatusPill } from './VsdcStatusPill.js';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
function initials(name) {
    const parts = name.split(/[\s._-]+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}
function AboutDialog({ open, onClose }) {
    const health = useHealth();
    const rows = [
        [en.about.cisName, health.data?.name ?? en.app.name],
        [en.about.cisVersion, health.data?.version ?? '—'],
        [
            en.about.api,
            health.isError ? en.dashboard.unavailable : (health.data?.status ?? en.dashboard.checking),
        ],
        [en.about.database, health.data?.db ?? '—'],
    ];
    return (_jsx(Dialog, { open: open, onClose: onClose, title: en.about.title, children: _jsxs("div", { className: "space-y-4 p-5", children: [_jsx("div", { className: "flex items-center gap-3", children: _jsx(Logo, { tone: "dark" }) }), _jsx("p", { className: "text-sm text-slate-600", children: en.about.note }), _jsx("dl", { className: "divide-y divide-slate-100 rounded-xl border border-slate-200", children: rows.map(([label, value]) => (_jsxs("div", { className: "flex justify-between px-4 py-2.5 text-sm", children: [_jsx("dt", { className: "text-slate-500", children: label }), _jsx("dd", { className: "font-medium text-slate-900", children: value })] }, label))) })] }) }));
}
/** Top bar shared by every page. */
export function Topbar({ onMenu }) {
    const { user, logout } = useAuth();
    const [searchOpen, setSearchOpen] = useState(false);
    const [aboutOpen, setAboutOpen] = useState(false);
    const [confirmSignOut, setConfirmSignOut] = useState(false);
    const [signingOut, setSigningOut] = useState(false);
    useEffect(() => {
        const onKey = (event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setSearchOpen(true);
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, []);
    const displayName = user?.fullName || user?.username || '';
    return (_jsxs("header", { className: "sticky top-0 z-30 flex h-[72px] items-center gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur sm:px-6", children: [_jsx(IconButton, { label: en.nav.openMenu, onClick: onMenu, children: _jsx(Menu, { className: "h-6 w-6" }) }), _jsx("span", { className: "text-lg font-semibold text-slate-900", children: en.app.backOffice }), _jsxs("div", { className: "ml-auto flex items-center gap-1 sm:gap-2", children: [_jsxs("button", { type: "button", onClick: () => setSearchOpen(true), className: "hidden h-11 w-80 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 text-sm text-slate-500 transition hover:border-slate-300 md:flex", children: [_jsx(Search, { className: "h-5 w-5", "aria-hidden": true }), _jsx("span", { className: "flex-1 text-left", children: en.topbar.search }), _jsx("kbd", { className: "rounded-md bg-slate-200/70 px-2 py-0.5 text-xs font-semibold text-slate-600", children: isMac ? '⌘ K' : 'Ctrl K' })] }), _jsx(VsdcStatusPill, {}), _jsx(IconButton, { label: en.topbar.search, className: "md:hidden", onClick: () => setSearchOpen(true), children: _jsx(Search, { className: "h-5 w-5" }) }), _jsx(NoticesBell, {}), _jsx(Popover, { className: "w-64 p-1.5", trigger: ({ toggle }) => (_jsx(IconButton, { label: en.topbar.help, onClick: toggle, children: _jsx(CircleHelp, { className: "h-6 w-6" }) })), children: (close) => (_jsxs("div", { className: "text-sm", children: [_jsxs("button", { type: "button", onClick: () => {
                                        close();
                                        setAboutOpen(true);
                                    }, className: "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-slate-700 hover:bg-slate-100", children: [_jsx(Info, { className: "h-4 w-4 text-slate-400", "aria-hidden": true }), " ", en.topbar.about] }), _jsxs("div", { className: "flex items-center gap-2.5 px-3 py-2 text-slate-500", children: [_jsx(Keyboard, { className: "h-4 w-4 text-slate-400", "aria-hidden": true }), _jsx("span", { className: "flex-1", children: en.topbar.shortcutSearch }), _jsx("kbd", { className: "rounded bg-slate-100 px-1.5 text-xs", children: isMac ? '⌘K' : 'Ctrl K' })] })] })) }), _jsx("span", { className: "mx-1 hidden h-10 w-px bg-slate-200 sm:block", "aria-hidden": true }), _jsx(Popover, { className: "w-60 p-1.5", trigger: ({ open, toggle }) => (_jsxs("button", { type: "button", onClick: toggle, "aria-expanded": open, "aria-label": en.topbar.userMenu, className: "flex items-center gap-3 rounded-xl py-1 pl-1 pr-2 transition hover:bg-slate-100", children: [_jsx("span", { className: "flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-sm font-bold text-white", children: initials(displayName) }), _jsxs("span", { className: "hidden text-left leading-tight sm:block", children: [_jsx("span", { className: "block text-[14px] font-semibold capitalize text-slate-900", children: displayName }), _jsx("span", { className: "block text-xs text-slate-500", children: user?.roleName ?? '—' })] }), _jsx(ChevronDown, { className: "hidden h-4 w-4 text-slate-500 sm:block", "aria-hidden": true })] })), children: (close) => (_jsxs("div", { className: "text-sm", children: [_jsxs("div", { className: "px-3 py-2", children: [_jsx("p", { className: "font-semibold capitalize text-slate-900", children: displayName }), _jsx("p", { className: "text-xs text-slate-500", children: user?.roleName ?? '—' })] }), _jsx("div", { className: "my-1 h-px bg-slate-100" }), _jsxs("button", { type: "button", onClick: () => {
                                        close();
                                        setConfirmSignOut(true);
                                    }, className: "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-red-600 hover:bg-red-50", children: [_jsx(LogOut, { className: "h-4 w-4", "aria-hidden": true }), " ", en.common.signOut] })] })) })] }), _jsx(CommandPalette, { open: searchOpen, onClose: () => setSearchOpen(false) }), _jsx(AboutDialog, { open: aboutOpen, onClose: () => setAboutOpen(false) }), _jsx(Dialog, { open: confirmSignOut, onClose: () => setConfirmSignOut(false), title: en.signOutConfirm.title, className: "max-w-md", children: _jsxs("div", { className: "space-y-5 p-5", children: [_jsx("p", { className: "text-sm text-slate-600", children: en.signOutConfirm.text }), _jsxs("div", { className: "flex justify-end gap-3", children: [_jsx(Button, { variant: "secondary", onClick: () => setConfirmSignOut(false), autoFocus: true, children: en.common.cancel }), _jsx(Button, { variant: "danger", disabled: signingOut, icon: _jsx(LogOut, { className: "h-4 w-4", "aria-hidden": true }), onClick: () => {
                                        setSigningOut(true);
                                        void logout().finally(() => setSigningOut(false));
                                    }, children: signingOut ? en.signOutConfirm.running : en.common.signOut })] })] }) })] }));
}
//# sourceMappingURL=Topbar.js.map