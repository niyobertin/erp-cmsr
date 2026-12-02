import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Hash } from 'lucide-react';
import { Card, ErrorState, LoadingState } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { api } from '../../lib/api.js';
const t = en.receiptCounters;
/**
 * Settings › Devices: receipt counters mirrored from the VSDC (CMSR-60): last number per label and the
 * total counter, with the last mismatch (the VSDC number wins) when there was one.
 */
export function ReceiptCountersPanel({ deviceId }) {
    const counters = useQuery({
        queryKey: ['receipts', 'counters', deviceId],
        queryFn: () => api.get(`/api/v1/receipts/counters?deviceId=${deviceId}`),
    });
    return (_jsxs(Card, { className: "space-y-4 p-6", children: [_jsxs("div", { className: "flex items-center gap-2", children: [_jsx(Hash, { className: "h-5 w-5 text-brand-600", "aria-hidden": true }), _jsx("h2", { className: "text-base font-semibold", children: t.title })] }), _jsx("p", { className: "text-sm text-slate-600", children: t.intro }), counters.isLoading && _jsx(LoadingState, {}), counters.isError && _jsx(ErrorState, { message: counters.error.message, onRetry: () => void counters.refetch() }), counters.data && (_jsxs(_Fragment, { children: [counters.data.lastMismatch && (_jsxs("p", { role: "alert", className: "flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900", children: [_jsx(AlertTriangle, { className: "mt-0.5 h-4 w-4 shrink-0", "aria-hidden": true }), t.mismatch(counters.data.lastMismatch.label, new Date(counters.data.lastMismatch.at).toLocaleString('en-GB', { timeZone: 'Africa/Kigali' }), counters.data.lastMismatch.note)] })), _jsxs("table", { className: "w-full text-left text-sm", children: [_jsx("thead", { children: _jsxs("tr", { className: "bg-slate-50 text-[12px] font-semibold text-slate-700", children: [_jsx("th", { className: "rounded-l-lg px-3 py-2", children: t.label }), _jsx("th", { className: "px-3 py-2", children: t.meaning }), _jsx("th", { className: "rounded-r-lg px-3 py-2 text-right", children: t.last })] }) }), _jsxs("tbody", { children: [counters.data.labels.map((row) => (_jsxs("tr", { className: "border-b border-slate-100", children: [_jsx("td", { className: "px-3 py-2 font-mono font-semibold", children: row.label }), _jsx("td", { className: "px-3 py-2 text-slate-600", children: t.labels[row.label] ?? row.label }), _jsx("td", { className: "px-3 py-2 text-right font-mono", children: row.lastNo })] }, row.label))), _jsxs("tr", { children: [_jsx("td", { className: "px-3 py-2 font-semibold", colSpan: 2, children: t.total }), _jsx("td", { className: "px-3 py-2 text-right font-mono font-semibold", "data-testid": "total-counter", children: counters.data.total })] })] })] })] }))] }));
}
//# sourceMappingURL=ReceiptCountersPanel.js.map