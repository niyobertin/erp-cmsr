import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react';
import { en } from '../../i18n/en.js';
export function Card({ className, children }) {
    return (_jsx("div", { className: clsx('rounded-2xl border border-slate-200/80 bg-white shadow-card', className), children: children }));
}
const tones = {
    blue: 'bg-brand-50 text-brand-600',
    green: 'bg-emerald-50 text-emerald-600',
    violet: 'bg-violet-50 text-violet-600',
    amber: 'bg-amber-50 text-amber-600',
    slate: 'bg-slate-100 text-slate-600',
};
/** Rounded tinted square holding an icon. */
export function IconTile({ tone = 'blue', size = 'md', children, }) {
    const box = { sm: 'h-8 w-8 rounded-lg', md: 'h-12 w-12 rounded-xl', lg: 'h-16 w-16 rounded-2xl' }[size];
    return (_jsx("span", { className: clsx('inline-flex shrink-0 items-center justify-center', box, tones[tone]), children: children }));
}
export function StatCard({ icon, tone, value, label, }) {
    return (_jsxs(Card, { className: "flex items-center gap-4 p-5", children: [_jsx(IconTile, { tone: tone, children: icon }), _jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "text-2xl font-bold leading-tight text-slate-900", children: value }), _jsx("p", { className: "truncate text-sm text-slate-500", children: label })] })] }));
}
export function PageHeader({ icon, title, description, actions, }) {
    return (_jsxs("div", { className: "flex flex-wrap items-center justify-between gap-4", children: [_jsxs("div", { className: "flex items-center gap-4", children: [_jsx(IconTile, { size: "lg", children: icon }), _jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold tracking-tight text-slate-900 sm:text-[24px]", children: title }), description && _jsx("p", { className: "mt-0.5 text-slate-600", children: description })] })] }), actions] }));
}
export function Badge({ tone = 'blue', children, }) {
    const styles = {
        blue: 'bg-brand-50 text-brand-700 ring-brand-100',
        green: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
        slate: 'bg-slate-100 text-slate-600 ring-slate-200',
        amber: 'bg-amber-50 text-amber-700 ring-amber-100',
        red: 'bg-red-50 text-red-700 ring-red-100',
    }[tone];
    return (_jsx("span", { className: clsx('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', styles), children: children }));
}
export function LoadingState({ label = en.common.loading }) {
    return (_jsxs("div", { className: "flex items-center justify-center gap-2 p-10 text-sm text-slate-500", children: [_jsx(Loader2, { className: "h-4 w-4 animate-spin", "aria-hidden": true }), " ", label] }));
}
export function EmptyState({ message }) {
    return (_jsxs("div", { className: "flex flex-col items-center gap-2 p-10 text-center text-sm text-slate-500", children: [_jsx(Inbox, { className: "h-8 w-8 text-slate-300", "aria-hidden": true }), message] }));
}
export function ErrorState({ message = en.common.error, onRetry, }) {
    return (_jsxs("div", { role: "alert", className: "flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700", children: [_jsx(AlertTriangle, { className: "h-5 w-5 shrink-0", "aria-hidden": true }), _jsx("span", { className: "flex-1", children: message }), onRetry && (_jsx("button", { type: "button", onClick: onRetry, className: "font-semibold underline", children: en.common.retry }))] }));
}
//# sourceMappingURL=Card.js.map