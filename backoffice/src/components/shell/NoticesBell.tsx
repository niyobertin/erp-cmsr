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

const countLabel = (count: number) => (count > 99 ? '99+' : String(count));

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

  return (
    <Popover
      className="w-80 p-4"
      trigger={({ toggle }) => (
        <span className="relative inline-flex">
          <IconButton
            label={
              count > 0
                ? `${en.topbar.notifications}: ${en.topbar.unreadNotices(count)}`
                : en.topbar.notifications
            }
            onClick={toggle}
          >
            <Bell className="h-4 w-4" />
          </IconButton>
          {count > 0 && (
            <span
              aria-hidden
              className="pointer-events-none absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-red-500 px-1 text-center text-2xs font-semibold leading-4 text-white ring-2 ring-white tabular-nums"
            >
              {countLabel(count)}
            </span>
          )}
        </span>
      )}
    >
      {(close) => <BellPanel count={count} onClose={close} />}
    </Popover>
  );
}

function BellPanel({ count, onClose }: { count: number; onClose: () => void }) {
  const latest = useNotices({ unread: true, pageSize: 5 });
  return (
    <div>
      <p className="text-sm font-semibold">{en.topbar.notifications}</p>
      {count === 0 ? (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">
          <Bell className="h-6 w-6 text-slate-300" aria-hidden />
          {en.topbar.noNotifications}
        </div>
      ) : (
        <>
          <p className="mt-1 text-xs text-slate-500">{en.topbar.unreadNotices(count)}</p>
          <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">
            {(latest.data?.data ?? []).map((notice) => (
              <li key={notice.noticeNo}>
                <Link
                  to={`/notices?no=${notice.noticeNo}`}
                  onClick={onClose}
                  className="block px-3 py-2.5 text-sm hover:bg-slate-50"
                >
                  <span className="block truncate font-medium text-slate-900">{notice.title}</span>
                  <span className="block text-xs text-slate-500">
                    {new Date(notice.registeredAt).toLocaleString()}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <Link
        to="/notices"
        onClick={onClose}
        className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline"
      >
        {en.topbar.allNotices} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </div>
  );
}
