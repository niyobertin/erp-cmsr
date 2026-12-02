import { jsx as _jsx } from "react/jsx-runtime";
import clsx from 'clsx';
import { PERMISSIONS } from '@cmsr/shared';
import { useOutboxDeadAlerts, usePermission } from '@cmsr/shared/react';
import { useQueryClient } from '@tanstack/react-query';
import { useOutboxCounts } from '../../features/rra/api.js';
import { en } from '../../i18n/en.js';
import { session } from '../../lib/api.js';
import { useToast } from '../ui/feedback.js';
/**
 * Sidebar count of RRA messages not yet sent (pending + failed + dead), red when any is DEAD.
 * Also turns "outbox.dead" socket events into a toast for managers (CMSR-31).
 */
export function OutboxBadge({ collapsed }) {
    const canSee = usePermission([
        PERMISSIONS.SETTINGS_MANAGE,
        PERMISSIONS.REPORTS_ALL,
        PERMISSIONS.AUDIT_VIEW,
    ]);
    const isManager = usePermission([PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.REPORTS_ALL]);
    const counts = useOutboxCounts(canSee);
    const queryClient = useQueryClient();
    const toast = useToast();
    useOutboxDeadAlerts({
        getAccessToken: session.getAccessToken,
        enabled: isManager,
        onDead: (event) => {
            toast.error(en.rra.queue.deadAlert(event.endpoint));
            void queryClient.invalidateQueries({ queryKey: ['outbox'] });
        },
    });
    const data = counts.data;
    if (!data)
        return null;
    const open = data.PENDING + data.FAILED + data.DEAD;
    if (open === 0)
        return null;
    const tone = data.DEAD > 0
        ? 'bg-red-500 text-white'
        : data.FAILED > 0
            ? 'bg-amber-400 text-slate-900'
            : 'bg-white/15 text-slate-100';
    if (collapsed)
        return (_jsx("span", { className: clsx('absolute right-1.5 top-1.5 h-2 w-2 rounded-full', tone), "aria-label": String(open) }));
    return (_jsx("span", { className: clsx('min-w-[1.5rem] rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums', tone), children: open > 999 ? '999+' : open }));
}
//# sourceMappingURL=OutboxBadge.js.map