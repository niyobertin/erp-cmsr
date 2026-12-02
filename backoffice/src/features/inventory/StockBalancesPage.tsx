import clsx from 'clsx';
import { Download, Info, Search, Warehouse } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CODE_CLASSES, STOCK_READ_PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useAuth } from '../auth/useAuth.js';
import { fetchBalances, useStockBalances, useWarehouses, type BalancesFilter } from './api.js';
import { downloadCsv, toCsv } from './csv.js';
import { formatQty, useCodeNames } from './format.js';
import { Pager } from './parts.js';

const t = en.inventory.balances;
const PAGE_SIZE = 25;

/** Inventory > Stock balances (CMSR-43): live ledger balances with search, warehouse filter and CSV export. */
export function StockBalancesPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const q = useDebouncedValue(search.trim(), 300);
  const warehouses = useWarehouses();
  const unitName = useCodeNames(CODE_CLASSES.QUANTITY_UNIT);
  useEffect(() => setPage(1), [q, warehouseId, lowOnly]);

  const filter: BalancesFilter = { q: q || undefined, warehouseId: warehouseId || undefined, lowOnly };
  const balances = useStockBalances({ ...filter, page, pageSize: PAGE_SIZE });
  const filtered = Boolean(q || warehouseId || lowOnly);
  const multiWarehouse = (warehouses.data?.length ?? 0) > 1;

  const exportCsv = async () => {
    setExporting(true);
    try {
      const rows: string[][] = [];
      for (let next = 1; ; next += 1) {
        const chunk = await fetchBalances({ ...filter, page: next, pageSize: 100 });
        for (const row of chunk.data) {
          rows.push([row.itemCd, row.name, row.warehouseName, row.qty, row.qtyUnitCd, row.safetyQty ?? '', row.low ? 'Yes' : 'No']);
        }
        if (next * 100 >= chunk.total) break;
      }
      const date = new Date().toISOString().slice(0, 10);
      downloadCsv(`stock-balances-${date}.csv`, toCsv([t.csvHeader, ...rows]));
      toast.success(t.exported(rows.length));
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Can permission={STOCK_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Warehouse className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            <Button size="lg" variant="secondary" icon={<Download className="h-5 w-5" />} disabled={exporting || !balances.data?.total} onClick={() => void exportCsv()}>
              {exporting ? t.exporting : t.exportCsv}
            </Button>
          }
        />

        {!activeBranchId ? (
          <EmptyState message={en.inventory.common.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
              <label className="relative min-w-[240px] flex-1">
                <span className="sr-only">{t.search}</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input className="field-input pl-9" placeholder={t.search} value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              <SearchSelect
                className="w-56"
                aria-label={en.inventory.common.warehouse}
                value={warehouseId}
                onChange={setWarehouseId}
                options={[{ value: '', label: en.inventory.common.allWarehouses }, ...(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))]}
              />
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={lowOnly} onChange={(event) => setLowOnly(event.target.checked)} />
                {t.lowOnly}
              </label>
            </div>

            <div className="p-2">
              {balances.isLoading && <LoadingState />}
              {balances.isError && <ErrorState message={balances.error.message} onRetry={() => void balances.refetch()} />}
              {balances.data?.data.length === 0 && <EmptyState message={filtered ? t.emptyFiltered : t.empty} />}
              {balances.data && balances.data.data.length > 0 && (
                <div className={clsx('overflow-x-auto transition-opacity', balances.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <th className="rounded-l-lg px-4 py-3">{t.columns.itemCd}</th>
                        <th className="px-4 py-3">{t.columns.name}</th>
                        {multiWarehouse && <th className="px-4 py-3">{t.columns.warehouse}</th>}
                        <th className="px-4 py-3 text-right">{t.columns.qty}</th>
                        <th className="px-4 py-3">{t.columns.unit}</th>
                        <th className="px-4 py-3 text-right">{t.columns.safety}</th>
                        <th className="rounded-r-lg px-4 py-3">{t.columns.status}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {balances.data.data.map((row) => {
                        const negative = row.qty.startsWith('-');
                        return (
                          <tr key={`${row.itemId}:${row.warehouseId}`} className={clsx('border-b border-slate-100 last:border-0', (row.low || negative) && 'bg-amber-50/60')}>
                            <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700">{row.itemCd}</td>
                            <td className="max-w-[300px] truncate px-4 py-3 font-medium text-slate-900">{row.name}</td>
                            {multiWarehouse && <td className="px-4 py-3">{row.warehouseName}</td>}
                            <td className={clsx('whitespace-nowrap px-4 py-3 text-right font-mono font-semibold', negative ? 'text-red-600' : row.low ? 'text-amber-700' : 'text-slate-900')}>
                              {formatQty(row.qty)}
                            </td>
                            <td className="px-4 py-3 text-slate-600" title={unitName(row.qtyUnitCd)}>
                              {row.qtyUnitCd}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-600">{row.safetyQty ? formatQty(row.safetyQty) : '—'}</td>
                            <td className="px-4 py-3">
                              {negative ? <Badge tone="red">{t.negative}</Badge> : row.low ? <Badge tone="amber">{t.low}</Badge> : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <Pager page={page} pageSize={PAGE_SIZE} total={balances.data?.total ?? 0} onPage={setPage} />
          </Card>
        )}

        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5" aria-hidden /> {en.inventory.common.deviceHint}
        </p>
      </div>
    </Can>
  );
}
