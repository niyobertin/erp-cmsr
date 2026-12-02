import { jsxs as _jsxs, jsx as _jsx } from "react/jsx-runtime";
import { ApiClientError, describeShortages } from '@cmsr/shared';
/** An API error as the cashier should read it (message, RRA code, stock shortages). */
export function ApiErrorAlert({ error }) {
    if (!error)
        return null;
    const api = error instanceof ApiClientError ? error : null;
    const details = (api?.details ?? {});
    const shortages = api?.code === 'INSUFFICIENT_STOCK' ? describeShortages(api.details) : [];
    return (_jsxs("div", { role: "alert", className: "rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700", children: [error instanceof Error ? error.message : 'Something went wrong', details.rraResultCd && _jsxs("span", { className: "block font-normal", children: ["RRA code ", details.rraResultCd] }), shortages.map((line) => (_jsx("span", { className: "block font-normal", children: line }, line)))] }));
}
//# sourceMappingURL=ApiErrorAlert.js.map