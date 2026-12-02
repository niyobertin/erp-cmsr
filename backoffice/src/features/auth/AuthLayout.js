import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Eye, EyeOff, Globe } from 'lucide-react';
import { forwardRef, useState } from 'react';
import { Logo } from '../../components/shell/Logo.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { en } from '../../i18n/en.js';
import { LoginHero } from './LoginHero.js';
/** Hero on the left, a card on the right: the frame of every signed-out screen. */
export function AuthLayout({ title, subtitle, children, wide, }) {
    return (_jsxs("div", { className: "grid min-h-screen bg-canvas lg:h-screen lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1fr)] lg:overflow-hidden", children: [_jsx(LoginHero, {}), _jsxs("section", { className: "relative flex flex-col px-4 py-4 sm:px-8 lg:overflow-y-auto", children: [_jsxs("div", { className: "flex items-center justify-between lg:absolute lg:right-8 lg:top-4 lg:z-10", children: [_jsx(Logo, { tone: "dark", className: "lg:hidden" }), _jsx(SearchSelect, { className: "w-44", "aria-label": en.login.language, value: "en", onChange: () => undefined, icon: _jsx(Globe, { className: "h-4 w-4 shrink-0 text-slate-500", "aria-hidden": true }), triggerClassName: "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50", options: [
                                    { value: 'en', label: 'English' },
                                    { value: 'rw', label: 'Kinyarwanda', disabled: true, tag: en.nav.soon },
                                    { value: 'fr', label: 'Français', disabled: true, tag: en.nav.soon },
                                ] })] }), _jsx("div", { className: "flex flex-1 items-center justify-center py-4 lg:py-6", children: _jsxs("div", { className: `relative w-full ${wide ? 'max-w-[600px]' : 'max-w-[500px]'} overflow-hidden rounded-3xl border border-slate-200/70 bg-white px-6 pb-12 pt-7 shadow-pop sm:px-10`, children: [_jsx("div", { className: "flex justify-center", children: _jsx(Logo, { tone: "dark" }) }), _jsx("h2", { className: "mt-4 text-center text-2xl font-extrabold tracking-tight text-slate-900", children: title }), subtitle && _jsx("p", { className: "mt-1.5 text-center text-sm text-slate-500", children: subtitle }), children, _jsx(Hills, {})] }) })] })] }));
}
function Hills() {
    return (_jsxs("svg", { className: "pointer-events-none absolute inset-x-0 bottom-0 h-10 w-full text-brand-300", viewBox: "0 0 520 64", preserveAspectRatio: "none", "aria-hidden": true, children: [_jsx("path", { d: "M0 64V44c60-18 100-24 150-10s80 8 120-14 90-26 130 0 80 30 120 14v30Z", fill: "currentColor", opacity: ".35" }), _jsx("path", { d: "M0 64V54c80-14 140-12 200 0s120 4 180-8 100-2 140 8v10Z", fill: "currentColor", opacity: ".45" })] }));
}
/** Label with an icon above a large input, as on the sign-in card. */
export function AuthField({ id, label, icon, error, hint, children, }) {
    return (_jsxs("div", { children: [_jsxs("label", { htmlFor: id, className: "mb-1.5 flex items-center gap-2 text-sm font-semibold text-slate-800", children: [icon, " ", label] }), children, error ? (_jsx("p", { role: "alert", className: "mt-1 text-xs text-red-600", children: error })) : (hint && _jsx("p", { className: "mt-1 text-xs text-slate-500", children: hint }))] }));
}
/** Password input with a show/hide toggle. */
export const PasswordInput = forwardRef(function PasswordInput(props, ref) {
    const [visible, setVisible] = useState(false);
    return (_jsxs("div", { className: "relative", children: [_jsx("input", { ref: ref, type: visible ? 'text' : 'password', className: "field-input h-11 pr-12 text-base", ...props }), _jsx("button", { type: "button", onClick: () => setVisible((value) => !value), "aria-label": visible ? en.login.hidePassword : en.login.showPassword, className: "absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-500 hover:text-slate-800", children: visible ? _jsx(EyeOff, { className: "h-5 w-5" }) : _jsx(Eye, { className: "h-5 w-5" }) })] }));
});
export function AuthError({ children }) {
    return (_jsx("p", { role: "alert", className: "rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700", children: children }));
}
//# sourceMappingURL=AuthLayout.js.map