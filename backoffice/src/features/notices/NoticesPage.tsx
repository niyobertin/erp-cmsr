import clsx from 'clsx';
import { CheckCheck, ExternalLink, Megaphone, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiClientError, PERMISSIONS, type NoticeDto } from '@cmsr/shared';
import { usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
} from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useCompanySync, useCompanySyncStates, useMarkNoticeRead, useNotices } from './api.js';

const t = en.notices;
const PAGE_SIZE = 20;
const when = (iso: string) => new Date(iso).toLocaleString();

/** Only http(s) links from RRA are shown as links. */
const safeUrl = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

/** RRA notices inbox (CMSR-27): list + detail pane. Opening a notice marks it read for the company. */
export function NoticesPage() {
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const notices = useNotices({
    unread: filter === 'unread' ? true : undefined,
    page,
    pageSize: PAGE_SIZE,
  });
  const markRead = useMarkNoticeRead();
  const selectedNo = params.get('no') ? Number(params.get('no')) : null;
  const [selected, setSelected] = useState<NoticeDto | null>(null);
  const canSync = usePermission(PERMISSIONS.SETTINGS_MANAGE);

  // Keep the detail pane on the selected notice as the list refreshes (read state, new pages).
  useEffect(() => {
    if (selectedNo === null) return setSelected(null);
    const found = notices.data?.data.find((notice) => notice.noticeNo === selectedNo);
    if (found) setSelected(found);
  }, [notices.data, selectedNo]);

  // Opening an unread notice marks it read.
  const { mutate } = markRead;
  useEffect(() => {
    if (selected && !selected.readAt) mutate(selected.noticeNo);
  }, [selected, mutate]);

  const open = (notice: NoticeDto) => {
    setSelected(notice);
    setParams({ no: String(notice.noticeNo) }, { replace: true });
  };

  const data = notices.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Megaphone className="h-8 w-8" />}
        title={t.title}
        description={t.intro}
        actions={canSync && <SyncButton />}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card className="flex min-h-[420px] flex-col overflow-hidden">
          <div
            className="flex items-center gap-2 border-b border-slate-100 px-4 py-3"
            role="tablist"
            aria-label={t.title}
          >
            {(['all', 'unread'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={filter === value}
                onClick={() => {
                  setFilter(value);
                  setPage(1);
                }}
                className={clsx(
                  'rounded-lg px-3 py-1.5 text-sm font-semibold transition',
                  filter === value
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-slate-600 hover:bg-slate-100',
                )}
              >
                {value === 'all' ? t.all : t.unread}
                {value === 'unread' && data && data.unread > 0 && (
                  <span className="ml-1.5 rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white tabular-nums">
                    {data.unread}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="flex-1">
            {notices.isLoading && <LoadingState />}
            {notices.isError && <ErrorState onRetry={() => void notices.refetch()} />}
            {data?.data.length === 0 && (
              <EmptyState message={filter === 'unread' ? t.emptyUnread : t.empty} />
            )}
            {data && data.data.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {data.data.map((notice) => {
                  const active = notice.noticeNo === selected?.noticeNo;
                  return (
                    <li key={notice.noticeNo}>
                      <button
                        type="button"
                        onClick={() => open(notice)}
                        aria-current={active || undefined}
                        className={clsx(
                          'flex w-full gap-3 px-4 py-3 text-left transition',
                          active ? 'bg-brand-50/70' : 'hover:bg-slate-50',
                        )}
                      >
                        <span
                          aria-hidden
                          className={clsx(
                            'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                            notice.readAt ? 'bg-transparent' : 'bg-brand-600',
                          )}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className={clsx(
                              'block truncate text-sm',
                              notice.readAt ? 'text-slate-700' : 'font-semibold text-slate-900',
                            )}
                          >
                            {notice.title}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-500">
                            {t.noticeNo(notice.noticeNo)} · {when(notice.registeredAt)}
                          </span>
                        </span>
                        {!notice.readAt && <span className="sr-only">{t.newBadge}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {data && pages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-sm text-slate-600">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                {t.previous}
              </Button>
              <span>{t.page(page, pages)}</span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= pages}
                onClick={() => setPage((value) => value + 1)}
              >
                {t.next}
              </Button>
            </div>
          )}
        </Card>

        <Card className="min-h-[420px] p-6">
          {!selected ? (
            <EmptyState message={t.pick} />
          ) : (
            <article className="space-y-4">
              <header className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{t.noticeNo(selected.noticeNo)}</span>
                  <span aria-hidden>·</span>
                  <span>{when(selected.registeredAt)}</span>
                  {selected.registrarName && (
                    <>
                      <span aria-hidden>·</span>
                      <span>{t.from(selected.registrarName)}</span>
                    </>
                  )}
                  {selected.readAt ? (
                    <Badge tone="slate">
                      <CheckCheck className="mr-1 inline h-3 w-3" aria-hidden />
                      {t.read(when(selected.readAt))}
                    </Badge>
                  ) : (
                    <Badge>{t.newBadge}</Badge>
                  )}
                </div>
                <h2 className="text-lg font-semibold text-slate-900">{selected.title}</h2>
              </header>
              <p className="whitespace-pre-line text-sm leading-6 text-slate-700">
                {selected.content}
              </p>
              {safeUrl(selected.detailUrl) && (
                <a
                  href={safeUrl(selected.detailUrl)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline"
                >
                  {t.openOnRra} <ExternalLink className="h-4 w-4" aria-hidden />
                </a>
              )}
            </article>
          )}
        </Card>
      </div>
    </div>
  );
}

function SyncButton() {
  const sync = useCompanySync();
  const states = useCompanySyncStates();
  const toast = useToast();
  const last = states.data?.find((state) => state.kind === 'notices')?.lastSyncAt;
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="secondary"
        icon={<RefreshCw className={clsx('h-4 w-4', sync.isPending && 'animate-spin')} />}
        disabled={sync.isPending}
        onClick={async () => {
          try {
            const result = await sync.mutateAsync('notices');
            toast.success(t.synced(result.created));
          } catch (caught) {
            toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
          }
        }}
      >
        {sync.isPending ? t.syncing : t.syncNow}
      </Button>
      {last && <span className="text-xs text-slate-500">{t.lastSync(when(last))}</span>}
    </div>
  );
}
