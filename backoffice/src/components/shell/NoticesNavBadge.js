import { jsx as _jsx } from "react/jsx-runtime";
import clsx from 'clsx';
import { useUnreadNoticeCount } from '../../features/notices/api.js';
/** Sidebar count of unread RRA notices (shares the bell's query, so no extra request). */
export function NoticesNavBadge({ collapsed }) {
    const unread = useUnreadNoticeCount().data ?? 0;
    if (unread === 0)
        return null;
    if (collapsed)
        return (_jsx("span", { className: clsx('absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-red-500'), "aria-label": String(unread) }));
    return (_jsx("span", { className: "min-w-[1.5rem] rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums text-white", children: unread > 99 ? '99+' : unread }));
}
//# sourceMappingURL=NoticesNavBadge.js.map