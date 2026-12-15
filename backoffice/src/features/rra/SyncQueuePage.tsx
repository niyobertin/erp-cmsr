import clsx from 'clsx';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { ListOrdered, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, OUTBOX_STATUSES, PERMISSIONS, type OutboxRowDto, type OutboxStatus } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useOutbox, useRetryOutbox } from './api.js';

const t = en.rra.queue;
const PAGE_SIZE = 25;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');

/** Settings > RRA sync queue (CMSR-31): the ordered outbox by status, with Retry for managers. */
export function SyncQueuePage() {
  const [status, setStatus] = useState<OutboxStatus>('PENDING');
  const [page, setPage] = useState(1);
  const queue = useOutbox(status, page, PAGE_SIZE);
  const canRetry = usePermission(PERMISSIONS.SETTINGS_MANAGE);
  const pages = queue.data ? Math.max(1, Math.ceil(queue.data.total / PAGE_SIZE)) : 1;

  return (
    <Can
      permission={[PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.REPORTS_ALL, PERMISSIONS.AUDIT_VIEW]}
      fallback={<ErrorState message={en.common.forbidden} />}
    >
      <div className="space-y-6">
        <PageHeader icon={<ListOrdered className="h-8 w-8" />} title={t.title} description={t.intro} />

        <Card className="overflow-hidden">
          <div role="tablist" aria-label={t.title} className="flex gap-1 border-b border-slate-100 px-4 pt-3">
            {OUTBOX_STATUSES.map((tab) => {
              const count = queue.data?.counts[tab];
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={tab === status}
                  onClick={() => {
                    setStatus(tab);
                    setPage(1);
                  }}
                  className={clsx(
                    '-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition',
                    tab === status ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
                  )}
                >
                  {t.tabs[tab]}
                  {count !== undefined && (
                    <span
                      className={clsx(
                        'rounded-full px-2 py-0.5 text-xs font-semibold',
                        tab === 'DEAD' && count > 0 ? 'bg-red-100 text-red-700' : tab === 'FAILED' && count > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600',
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {status === 'DEAD' && <p className="border-b border-slate-100 bg-red-50/60 px-6 py-3 text-sm text-red-700">{t.deadHint}</p>}

          <div className="p-2" role="tabpanel">
            {queue.isLoading && <LoadingState />}
            {queue.isError && <ErrorState onRetry={() => void queue.refetch()} />}
            {queue.data?.data.length === 0 && <EmptyState message={t.empty[status]} />}
            {queue.data && queue.data.data.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <th className="rounded-l-lg px-3 py-3">{t.columns.id}</th>
                      <th className="px-3 py-3">{t.columns.endpoint}</th>
                      <th className="px-3 py-3">{t.columns.source}</th>
                      <th className="px-3 py-3 text-right">{t.columns.attempts}</th>
                      <th className="px-3 py-3">{status === 'SENT' ? t.columns.sent : status === 'PENDING' ? t.columns.created : t.columns.next}</th>
                      <th className="px-3 py-3">{t.columns.error}</th>
                      <th className="rounded-r-lg px-3 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {queue.data.data.map((row) => (
                      <QueueRow key={row.id} row={row} canRetry={canRetry} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {queue.data && pages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-6 py-3 text-sm text-slate-600">
              <span>{t.page(page, pages)}</span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                  {t.previous}
                </Button>
                <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>
                  {t.next}
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </Can>
  );
}

function QueueRow({ row, canRetry }: { row: OutboxRowDto; canRetry: boolean }) {
  const retry = useRetryOutbox();
  const toast = useToast();
  const run = async () => {
    try {
      await retry.mutateAsync(row.id);
      toast.success(t.retried(row.id));
    } catch (caught) {
      toast.error(caught instanceof ApiClientError ? caught.message : en.common.error);
    }
  };
  return (
    <tr className="border-b border-slate-100 align-top last:border-0">
      <td className="px-3 py-3 font-mono text-xs text-slate-500">{row.id}</td>
      <td className="px-3 py-3">
        <span className="font-mono text-xs text-slate-900">{row.endpoint}</span>
        {row.dependsOn && <span className="block text-xs text-slate-500">{t.dependsOn(row.dependsOn)}</span>}
      </td>
      <td className="px-3 py-3 text-slate-700">
        {row.sourceType}
        <span className="block max-w-[180px] truncate font-mono text-xs text-slate-400" title={row.sourceId}>
          {row.sourceId}
        </span>
      </td>
      <td className="px-3 py-3 text-right tabular-nums">{row.attempts}</td>
      <td className="whitespace-nowrap px-3 py-3 text-slate-600">
        {row.status === 'SENT' ? when(row.sentAt) : row.status === 'PENDING' ? when(row.createdAt) : when(row.nextTryAt)}
      </td>
      <td className="max-w-[320px] px-3 py-3 text-slate-600">
        {row.lastError ? (
          <span>
            {row.lastResultCd && <span className="mr-1 font-mono text-xs text-slate-400">[{row.lastResultCd}]</span>}
            {row.lastError}
          </span>
        ) : (
          '—'
        )}
      </td>
      <td className="px-3 py-3 text-right">
        {canRetry && (row.status === 'FAILED' || row.status === 'DEAD') && (
          <RowMenu label={en.common.actions} items={[{ label: t.retry, icon: <RotateCcw className="h-4 w-4" aria-hidden />, disabled: retry.isPending, onSelect: () => void run() }]} />
        )}
      </td>
    </tr>
  );
}
