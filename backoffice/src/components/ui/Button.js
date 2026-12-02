import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import clsx from 'clsx';
const variants = {
    primary: 'bg-gradient-to-b from-brand-600 to-brand-700 text-white shadow-sm hover:from-brand-500 hover:to-brand-600 disabled:from-brand-400 disabled:to-brand-400',
    secondary: 'border border-slate-300 bg-white text-slate-700 shadow-sm hover:bg-slate-50',
    ghost: 'text-slate-600 hover:bg-slate-100',
    danger: 'border border-red-200 bg-white text-red-600 hover:bg-red-50',
    dangerSolid: 'bg-red-600 text-white shadow-sm hover:bg-red-700 disabled:bg-red-400',
};
const sizes = {
    sm: 'h-8 gap-1.5 px-3 text-sm',
    md: 'h-10 gap-2 px-4 text-sm',
    lg: 'h-12 gap-2.5 px-5 text-base',
};
export function Button({ variant = 'primary', size = 'md', icon, className, children, type = 'button', ...rest }) {
    return (_jsxs("button", { type: type, className: clsx('inline-flex items-center justify-center rounded-lg font-semibold transition disabled:cursor-not-allowed disabled:opacity-70', variants[variant], sizes[size], className), ...rest, children: [icon, children] }));
}
/** Square icon-only button with an accessible label. */
export function IconButton({ label, className, children, ...rest }) {
    return (_jsx("button", { type: "button", "aria-label": label, title: label, className: clsx('relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900', className), ...rest, children: children }));
}
//# sourceMappingURL=Button.js.map