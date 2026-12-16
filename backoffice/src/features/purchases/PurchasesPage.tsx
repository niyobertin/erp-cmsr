import clsx from 'clsx';
import { Plus, Search, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import { PERMISSIONS, PURCHASE_READ_PERMISSIONS } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useAuth } from '../auth/useAuth.js';
import { Pager } from '../inventory/parts.js';
import { formatMoney } from '../reports/format.js';
import { useToast } from '../../components/ui/feedback.js';
import { usePurchases, useSyncIncoming } from './api.js';
import { PullStatusBar } from './PullStatusBar.js';
import { NewPurchaseDrawer } from './NewPurchaseDrawer.js';
import { PurchaseDrawer } from './PurchaseDrawer.js';

const t = en.purchases.list;
const KINDS = ['', 'purchase', 'return'] as const;

/** Purchases > Purchases (CMSR-63): every numbered purchase document, manual entry and returns. */
export function PurchasesPage() {
  const { activeBranchId } = useAuth();
  const canManage = usePermission([PERMISSIONS.PURCHASES_MANAGE]);
  const [kind, setKind] = useState<(typeof KINDS)[number]>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const toast = useToast();
  const sync = useSyncIncoming();
  const q = useDebouncedValue(search.trim(), 300);
  const rows = usePurchases(kind, q, page, { from, to });
  const pull = async () => {
    try {
      const result = await sync.mutateAsync();
      toast.success(en.purchases.pull.done(result.received, result.duplicates));
      if (result.unreadable) toast.error(en.purchases.pull.unreadable(result.unreadable));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={PURCHASE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<ShoppingBag className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canManage && activeBranchId ? (
              <Button size="lg" icon={<Plus className="h-5 w-5" />} onClick={() => setCreating(true)}>
                {t.new}
              </Button>
            ) : undefined
          }
        />
        {activeBranchId && <PullStatusBar kind="purchases" onPull={canManage ? () => void pull() : undefined} pulling={sync.isPending} />}
        {!activeBranchId ? (
          <EmptyState message={en.purchases.incoming.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3">
              <div role="tablist" aria-label={t.kind} className="flex gap-1">
                {KINDS.map((value) => (
                  <button
                    key={value || 'all'}
                    type="button"
                    role="tab"
                    aria-selected={kind === value}
                    onClick={() => {
                      setKind(value);
                      setPage(1);
                    }}
                    className={clsx('rounded-control px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', kind === value ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100')}
                  >
                    {t.kinds[value || 'all']}
                  </button>
                ))}
              </div>
              <label className="ml-auto space-y-1 text-xs font-medium text-slate-600">
                <span>{en.purchases.pull.from}</span>
                <input type="date" className="field-input" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                <span>{en.purchases.pull.to}</span>
                <input type="date" className="field-input" value={to} min={from || undefined} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
              </label>
              <label className="relative min-w-[240px]">
                <span className="sr-only">{t.search}</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input className="field-input pl-9" placeholder={t.search} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
              </label>
            </div>
            <div className="p-2">
              {rows.isLoading && <LoadingState />}
              {rows.isError && <ErrorState message={rows.error.message} onRetry={() => void rows.refetch()} />}
              {rows.data?.data.length === 0 && <EmptyState message={t.empty} />}
              {rows.data && rows.data.data.length > 0 && (
                <div className={clsx('overflow-x-auto', rows.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[860px] text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                        <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.no}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.type}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.supplier}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.date}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.total}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.rra}</th>
                        <th scope="col" className="rounded-r-lg px-4 py-3"><span className="sr-only">{t.open}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.data.data.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-3 font-mono font-semibold">{row.invcNo}</td>
                          <td className="px-4 py-3">
                            {row.receiptTypeCd === 'R' ? <Badge tone="amber">{t.returnOf(row.orgInvcNo)}</Badge> : <Badge tone={row.status === 'CANCELLED' ? 'slate' : 'blue'}>{row.status === 'CANCELLED' ? t.rejected : row.registrationType === 'A' ? t.fromRra : t.manual}</Badge>}
                          </td>
                          <td className="px-4 py-3">
                            <span className="block font-medium text-slate-900">{row.supplierName}</span>
                            {row.spplrTin && <span className="font-mono text-xs text-slate-500">TIN {row.spplrTin}</span>}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">{row.purchaseDate}</td>
                          <td className={clsx('whitespace-nowrap px-4 py-3 text-right font-mono font-semibold', row.receiptTypeCd === 'R' && 'text-amber-800')}>{row.receiptTypeCd === 'R' ? '-' : ''}{formatMoney(row.totalAmount)}</td>
                          <td className="px-4 py-3">
                            <Badge tone={row.syncStatus === 'SENT' ? 'green' : row.syncStatus === 'FAILED' ? 'red' : 'slate'}>{t.sync[row.syncStatus]}</Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <RowMenu label={en.common.actions} items={[{ label: t.open, onSelect: () => setOpenId(row.id) }]} />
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
        {creating && <NewPurchaseDrawer onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOpenId(id); }} />}
        <PurchaseDrawer id={openId} onClose={() => setOpenId(null)} canManage={canManage} />
      </div>
    </Can>
  );
}
