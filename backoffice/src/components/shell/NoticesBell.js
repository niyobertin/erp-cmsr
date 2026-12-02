import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { Bell, ExternalLink } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useNoticeAlerts } from '@cmsr/shared/react';
import { Link } from 'react-router-dom';
import { useNotices, useUnreadNoticeCount } from '../../features/notices/api.js';
import { en } from '../../i18n/en.js';
import { session } from '../../lib/api.js';
import { IconButton } from '../ui/Button.js';
import { useToast } from '../ui/feedback.js';
import { Popover } from '../ui/Popover.js';
const countLabel = (count) => (count > 99 ? '99+' : String(count));
/**
 * Top-bar bell (CMSR-27): unread RRA notices for the company. "notice.new" socket events refresh it
 * at once and show a toast; useUnreadNoticeCount polls every 5 minutes as a fallback.
 */
export function NoticesBell() {
    const unread = useUnreadNoticeCount();
    const queryClient = useQueryClient();
    const toast = useToast();
    useNoticeAlerts({
        getAccessToken: session.getAccessToken,
        enabled: true,
        onNotice: (event) => {
            toast.info(en.notices.newToast(event.title));
            void queryClient.invalidateQueries({ queryKey: ['notices'] });
        },
    });
    const count = unread.data ?? 0;
    return (_jsx(Popover, { className: "w-80 p-4", trigger: ({ toggle }) => (_jsxs("span", { className: "relative inline-flex", children: [_jsx(IconButton, { label: count > 0
                        ? `${en.topbar.notifications}: ${en.topbar.unreadNotices(count)}`
                        : en.topbar.notifications, onClick: toggle, children: _jsx(Bell, { className: "h-6 w-6" }) }), count > 0 && (_jsx("span", { "aria-hidden": true, className: "pointer-events-none absolute right-1 top-1 min-w-[1.25rem] rounded-full bg-red-500 px-1 text-center text-[11px] font-bold leading-5 text-white ring-2 ring-white tabular-nums", children: countLabel(count) }))] })), children: (close) => _jsx(BellPanel, { count: count, onClose: close }) }));
}
function BellPanel({ count, onClose }) {
    const latest = useNotices({ unread: true, pageSize: 5 });
    return (_jsxs("div", { children: [_jsx("p", { className: "text-sm font-semibold", children: en.topbar.notifications }), count === 0 ? (_jsxs("div", { className: "mt-3 flex flex-col items-center gap-2 rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500", children: [_jsx(Bell, { className: "h-6 w-6 text-slate-300", "aria-hidden": true }), en.topbar.noNotifications] })) : (_jsxs(_Fragment, { children: [_jsx("p", { className: "mt-1 text-xs text-slate-500", children: en.topbar.unreadNotices(count) }), _jsx("ul", { className: "mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100", children: (latest.data?.data ?? []).map((notice) => (_jsx("li", { children: _jsxs(Link, { to: `/notices?no=${notice.noticeNo}`, onClick: onClose, className: "block px-3 py-2.5 text-sm hover:bg-slate-50", children: [_jsx("span", { className: "block truncate font-medium text-slate-900", children: notice.title }), _jsx("span", { className: "block text-xs text-slate-500", children: new Date(notice.registeredAt).toLocaleString() })] }) }, notice.noticeNo))) })] })), _jsxs(Link, { to: "/notices", onClick: onClose, className: "mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline", children: [en.topbar.allNotices, " ", _jsx(ExternalLink, { className: "h-3.5 w-3.5", "aria-hidden": true })] })] }));
}
//# sourceMappingURL=NoticesBell.js.map