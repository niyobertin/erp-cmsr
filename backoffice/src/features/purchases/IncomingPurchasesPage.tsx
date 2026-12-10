import clsx from 'clsx';
import { Inbox, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { INCOMING_PURCHASE_STATUSES, PURCHASE_READ_PERMISSIONS, PERMISSIONS, type IncomingPurchaseStatus } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { Pager } from '../inventory/parts.js';
import { formatMoney } from '../reports/format.js';
import { useIncomingPurchases, useSyncIncoming } from './api.js';
import { IncomingPurchaseDrawer } from './IncomingPurchaseDrawer.js';
import { STATUS_TONE } from './status.js';

const t = en.purchases.incoming;
const ymd = (value: string | null) => (value && /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : '—');

/** Purchases > RRA purchases (CMSR-62): purchases other VSDC taxpayers made to us, to accept or reject. */
export function IncomingPurchasesPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const canManage = usePermission([PERMISSIONS.PURCHASES_MANAGE]);
  const [status, setStatus] = useState<IncomingPurchaseStatus | ''>('NEW');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = useIncomingPurchases(status, page);
  const sync = useSyncIncoming();

  const runSync = async () => {
    try {
      const result = await sync.mutateAsync();
      toast.success(t.synced(result.received, result.duplicates));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={PURCHASE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Inbox className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canManage ? (
              <Button size="lg" variant="secondary" icon={<RefreshCw className={clsx('h-5 w-5', sync.isPending && 'animate-spin')} />} disabled={sync.isPending || !activeBranchId} onClick={() => void runSync()}>
                {sync.isPending ? t.syncing : t.sync}
              </Button>
            ) : undefined
          }
        />
        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div role="tablist" aria-label={t.status} className="flex flex-wrap gap-1 border-b border-slate-100 p-3">
              {(['', ...INCOMING_PURCHASE_STATUSES] as const).map((value) => (
                <button
                  key={value || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={status === value}
                  onClick={() => {
                    setStatus(value);
                    setPage(1);
                  }}
                  className={clsx(
                    'rounded-lg px-3.5 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300',
                    status === value ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100',
                  )}
                >
                  {value ? t.statuses[value] : t.all}
                </button>
              ))}
            </div>
            <div className="p-2">
              {rows.isLoading && <LoadingState />}
              {rows.isError && <ErrorState message={rows.error.message} onRetry={() => void rows.refetch()} />}
              {rows.data?.data.length === 0 && <EmptyState message={status === 'NEW' ? t.emptyNew : t.empty} />}
              {rows.data && rows.data.data.length > 0 && (
                <div className={clsx('overflow-x-auto', rows.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[860px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.supplier}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.invoice}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.date}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.items}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.total}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.status}</th>
                        <th scope="col" className="rounded-r-lg px-4 py-3"><span className="sr-only">{t.open}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.data.data.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-3">
                            <span className="block font-medium text-slate-900">{row.spplrNm ?? row.spplrTin}</span>
                            <span className="font-mono text-xs text-slate-500">TIN {row.spplrTin} · {row.spplrBhfId}</span>
                          </td>
                          <td className="px-4 py-3 font-mono">{row.spplrInvcNo}</td>
                          <td className="whitespace-nowrap px-4 py-3">{ymd(row.salesDate)}</td>
                          <td className="px-4 py-3 text-right font-mono">{row.itemCount}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold">{formatMoney(row.totAmt)}</td>
                          <td className="px-4 py-3">
                            <Badge tone={STATUS_TONE[row.status]}>{t.statuses[row.status]}</Badge>
                            {row.purchaseInvcNo !== null && <span className="ml-2 font-mono text-xs text-slate-500">#{row.purchaseInvcNo}</span>}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button size="sm" variant={row.status === 'NEW' && canManage ? 'primary' : 'secondary'} onClick={() => setOpenId(row.id)}>
                              {row.status === 'NEW' && canManage ? t.review : t.open}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <Pager page={page} pageSize={25} total={rows.data?.total ?? 0} onPage={setPage} />
          </Card>
        )}
        <IncomingPurchaseDrawer id={openId} onClose={() => setOpenId(null)} canManage={canManage} />
      </div>
    </Can>
  );
}
