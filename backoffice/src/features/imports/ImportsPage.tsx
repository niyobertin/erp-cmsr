import clsx from 'clsx';
import { PackageOpen, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiClientError, IMPORT_READ_PERMISSIONS, IMPORT_STATUS_CODES, IMPORT_WRITE_PERMISSIONS, type ImportItemDto, type ImportStatusCd } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useAuth } from '../auth/useAuth.js';
import { Pager } from '../inventory/parts.js';
import { formatMoney } from '../reports/format.js';
import { useApproveImport, useImports, useSyncImports } from './api.js';
import { PullStatusBar } from '../purchases/PullStatusBar.js';
import { CancelImportDialog, MapImportDialog } from './ImportDecisionDialogs.js';

const t = en.imports;
const PAGE_SIZE = 25;
const TONES: Record<ImportStatusCd, 'slate' | 'amber' | 'green' | 'red'> = { '1': 'slate', '2': 'amber', '3': 'green', '4': 'red' };

/** Purchases › Imports (CMSR-66): customs declarations made under our TIN, with status and RWF value. */
export function ImportsPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const canSync = usePermission(IMPORT_WRITE_PERMISSIONS);
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [requestDate, setRequestDate] = useState('');
  const [syncError, setSyncError] = useState<string | null>(null);
  const q = useDebouncedValue(search.trim(), 300);
  useEffect(() => setPage(1), [status, from, to, q]);
  const rows = useImports({ status: status || undefined, from: from || undefined, to: to || undefined, q: q || undefined, page, pageSize: PAGE_SIZE });
  const sync = useSyncImports();
  const approve = useApproveImport();
  const confirm = useConfirm();
  const [mapping, setMapping] = useState<ImportItemDto | null>(null);
  const [cancelling, setCancelling] = useState<ImportItemDto | null>(null);

  const approveRow = async (row: ImportItemDto) => {
    const ok = await confirm({
      title: t.approveConfirm.title,
      message: t.approveConfirm.message(`${formatMoney(row.qty)} ${row.qtyUnitCd ?? ''}`.trim(), row.itemName, formatMoney(row.landedCost ?? '0')),
      confirmLabel: t.approveConfirm.confirm,
      danger: false,
    });
    if (!ok) return;
    try {
      await approve.mutateAsync({ id: row.id });
      toast.success(t.approveConfirm.done);
    } catch (caught) {
      toast.error(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    }
  };

  const runSync = async () => {
    setSyncError(null);
    try {
      const result = await sync.mutateAsync(requestDate || undefined);
      toast.success(t.synced(result.received, result.updated));
      setRequestDate('');
    } catch (caught) {
      // The request-date rule (RRA #66/#67): an older date is refused with the date to beat.
      setSyncError(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={IMPORT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<PackageOpen className="h-8 w-8" />} title={t.title} description={t.intro} />
        {activeBranchId && <PullStatusBar kind="imports" />}
        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
              <input className="field-input min-w-[220px] flex-1" placeholder={t.search} aria-label={t.search} value={search} onChange={(event) => setSearch(event.target.value)} />
              <select className="field-input w-40" aria-label={t.status} value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">{t.allStatuses}</option>
                {IMPORT_STATUS_CODES.map((code) => (
                  <option key={code} value={code}>
                    {t.statuses[code]}
                  </option>
                ))}
              </select>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                <span>{t.from}</span>
                <input type="date" className="field-input" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600">
                <span>{t.to}</span>
                <input type="date" className="field-input" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
              </label>
              {canSync && (
                <span className="ml-auto flex flex-wrap items-end gap-2">
                  <label className="space-y-1 text-xs font-medium text-slate-600">
                    <span>{t.requestDate}</span>
                    <input type="date" className="field-input" aria-label={t.requestDate} value={requestDate} onChange={(event) => setRequestDate(event.target.value)} />
                  </label>
                  <Button variant="secondary" icon={<RefreshCw className={clsx('h-4 w-4', sync.isPending && 'animate-spin')} />} disabled={sync.isPending} onClick={() => void runSync()}>
                    {sync.isPending ? t.syncing : t.sync}
                  </Button>
                </span>
              )}
            </div>
            {syncError && (
              <div className="px-4 pt-3">
                <ErrorState message={syncError} />
              </div>
            )}
            {canSync && <p className="px-4 pt-3 text-xs text-slate-500">{t.requestDateHint}</p>}
            <div className="p-2">
              {rows.isLoading && <LoadingState />}
              {rows.isError && <ErrorState message={rows.error.message} onRetry={() => void rows.refetch()} />}
              {rows.data?.data.length === 0 && <EmptyState message={t.empty} />}
              {rows.data && rows.data.data.length > 0 && (
                <div className={clsx('overflow-x-auto', rows.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[1100px] text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                        <th scope="col" className="rounded-l-lg px-3 py-3">{t.columns.date}</th>
                        <th scope="col" className="px-3 py-3">{t.columns.declaration}</th>
                        <th scope="col" className="px-3 py-3">{t.columns.hsCode}</th>
                        <th scope="col" className="px-3 py-3">{t.columns.item}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t.columns.qty}</th>
                        <th scope="col" className="px-3 py-3">{t.columns.supplier}</th>
                        <th scope="col" className="px-3 py-3">{t.columns.agent}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t.columns.foreign}</th>
                        <th scope="col" className="px-3 py-3 text-right">{t.columns.rwf}</th>
                        <th scope="col" className="px-3 py-3">{t.columns.status}</th>
                        {canSync && <th scope="col" className="rounded-r-lg px-3 py-3 text-right">{t.columns.actions}</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.data.data.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 last:border-0">
                          <td className="whitespace-nowrap px-3 py-3">{row.declarationDate}</td>
                          <td className="px-3 py-3 font-mono text-xs font-semibold text-brand-700">
                            {row.declarationNo}
                            <span className="block font-normal text-slate-400">#{row.itemSeq}</span>
                          </td>
                          <td className="px-3 py-3 font-mono text-xs">{row.hsCode}</td>
                          <td className="max-w-[220px] px-3 py-3">
                            <span className="block truncate font-medium text-slate-900">{row.itemName}</span>
                            {row.originCountry && <span className="text-xs text-slate-500">{row.originCountry}</span>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono">
                            {formatMoney(row.qty)} {row.qtyUnitCd ?? ''}
                          </td>
                          <td className="max-w-[180px] truncate px-3 py-3">{row.supplierName ?? '—'}</td>
                          <td className="max-w-[140px] truncate px-3 py-3">{row.agentName ?? '—'}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono">{row.fcurAmount ? `${formatMoney(row.fcurAmount)} ${row.fcurCode ?? ''}` : '—'}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold">{row.rwfValue ? formatMoney(row.rwfValue) : '—'}</td>
                          <td className="px-3 py-3">
                            <Badge tone={TONES[row.statusCd]}>{row.statusLabel}</Badge>
                            {row.mappedItemId && row.statusCd !== '4' && (
                              <span className="mt-1 block text-xs text-slate-500">
                                {t.mapped}
                                {row.landedCost ? ` · ${t.landed(formatMoney(row.landedCost))}` : ''}
                              </span>
                            )}
                            {row.syncStatus === 'PENDING' && <span className="mt-1 block text-xs text-amber-700">{t.reportedWaiting}</span>}
                            {row.syncStatus === 'FAILED' && <span className="mt-1 block text-xs text-red-600">{t.reportedFailed(row.syncError ?? '')}</span>}
                          </td>
                          {canSync && (
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              {(row.statusCd === '1' || row.statusCd === '2') && (
                                <span className="inline-flex gap-1.5">
                                  <Button size="sm" variant="secondary" onClick={() => setMapping(row)}>
                                    {row.mappedItemId ? t.actions.remap : t.actions.map}
                                  </Button>
                                  <Button size="sm" disabled={!row.mappedItemId || approve.isPending} onClick={() => void approveRow(row)}>
                                    {t.actions.approve}
                                  </Button>
                                  <Button size="sm" variant="danger" onClick={() => setCancelling(row)}>
                                    {t.actions.cancel}
                                  </Button>
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <Pager page={page} pageSize={PAGE_SIZE} total={rows.data?.total ?? 0} onPage={setPage} />
          </Card>
        )}
        <MapImportDialog row={mapping} onClose={() => setMapping(null)} />
        <CancelImportDialog row={cancelling} onClose={() => setCancelling(null)} />
      </div>
    </Can>
  );
}
