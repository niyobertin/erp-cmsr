import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import clsx from 'clsx';
import { useVsdcStatus } from '@cmsr/shared/react';
import { useAuth } from '../../features/auth/useAuth.js';
import { en } from '../../i18n/en.js';
import { api, session } from '../../lib/api.js';
const TONE = {
    OK: { dot: 'bg-emerald-500', pill: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
    DEGRADED: { dot: 'bg-amber-500', pill: 'border-amber-200 bg-amber-50 text-amber-800' },
    BLOCKED: { dot: 'bg-red-500 animate-pulse', pill: 'border-red-200 bg-red-50 text-red-700' },
};
const time = (iso) => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
/** Live VSDC status of the active branch's device (CMSR-30). Hidden when there is no device to watch. */
export function VsdcStatusPill() {
    const { user, activeBranchId } = useAuth();
    const { health } = useVsdcStatus({
        api,
        getAccessToken: session.getAccessToken,
        enabled: Boolean(user),
        branchId: activeBranchId,
    });
    if (!health)
        return null;
    const t = en.vsdcStatus;
    const since = time(health.since);
    const lastOk = time(health.lastOkAt);
    return (_jsxs("span", { role: "status", title: [t.description[health.status], lastOk ? t.lastOk(lastOk) : t.neverOk].join(' '), className: clsx('hidden h-9 items-center gap-2 rounded-full border px-3 text-xs font-semibold lg:inline-flex', TONE[health.status].pill), children: [_jsx("span", { className: clsx('h-2 w-2 rounded-full', TONE[health.status].dot), "aria-hidden": true }), t.label, ": ", t.status[health.status], since && _jsx("span", { className: "font-normal opacity-80", children: t.since(since) })] }));
}
//# sourceMappingURL=VsdcStatusPill.js.map