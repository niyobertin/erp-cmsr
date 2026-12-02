import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
/** Label + control + error/hint, the one layout for every form field. */
export function Field({ label, required, error, hint, className, children, }) {
    return (_jsxs("label", { className: clsx('block', className), children: [_jsxs("span", { className: "mb-1.5 block text-sm font-semibold text-slate-800", children: [label, " ", required && _jsx("span", { className: "text-red-500", children: "*" })] }), children, error ? (_jsx("span", { role: "alert", className: "mt-1 block text-xs text-red-600", children: error })) : (hint && _jsx("span", { className: "mt-1 block text-xs text-slate-500", children: hint }))] }));
}
/** Read-only label/value pair for detail cards. */
export function Detail({ label, value, mono, }) {
    return (_jsxs("div", { className: "min-w-0", children: [_jsx("dt", { className: "text-xs font-medium uppercase tracking-wide text-slate-500", children: label }), _jsx("dd", { className: clsx('mt-0.5 truncate text-sm text-slate-900', mono && 'font-mono'), children: value ?? '—' })] }));
}
//# sourceMappingURL=Field.js.map