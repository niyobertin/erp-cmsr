import clsx from 'clsx';
import { Download, Scale } from 'lucide-react';
import { useState } from 'react';
import { REPORT_READ_PERMISSIONS } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { useCategories } from '../categories/api.js';
import { useWarehouses } from '../inventory/api.js';
import { downloadCsv, toCsv } from '../inventory/csv.js';
import { formatQty } from '../inventory/format.js';
import { useStockValuation } from './api.js';
import { formatMoney } from './format.js';

const t = en.costingReports.valuation;
const common = en.costingReports.common;

/** Reports > Stock valuation (CMSR-48): Σ qty × weighted-average cost, live or at the end of a past day. */
export function StockValuationPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const [warehouseId, setWarehouseId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [asOf, setAsOf] = useState('');
  const warehouses = useWarehouses();
  const categories = useCategories();
  const valuation = useStockValuation({ warehouseId: warehouseId || undefined, categoryId: categoryId || undefined, asOf: asOf || undefined });
  const multiWarehouse = (warehouses.data?.length ?? 0) > 1;
  const rows = valuation.data?.rows ?? [];

  const exportCsv = () => {
    const body = rows.map((row) => [row.itemCd, row.name, row.categoryName ?? '', row.warehouseName, row.qty, row.avgCost, row.value]);
    const stamp = asOf || new Date().toISOString().slice(0, 10);
    downloadCsv(`stock-valuation-${stamp}.csv`, toCsv([t.csvHeader, ...body, [common.total, '', '', '', '', '', valuation.data?.totalValue ?? '0.00']]));
    toast.success(common.exported(body.length));
  };

  return (
    <Can permission={REPORT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Scale className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            <Button size="lg" variant="secondary" icon={<Download className="h-5 w-5" />} disabled={rows.length === 0} onClick={exportCsv}>
              {common.exportCsv}
            </Button>
          }
        />
        {!activeBranchId ? (
          <EmptyState message={common.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
              <div className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                <label htmlFor="valuation-asof">{t.asOf}</label>
                <input id="valuation-asof" type="date" className="field-input w-44" value={asOf} max={new Date().toISOString().slice(0, 10)} onChange={(event) => setAsOf(event.target.value)} aria-describedby="valuation-asof-hint" />
                <span id="valuation-asof-hint" className="text-xs font-normal text-slate-500">{t.asOfHint}</span>
              </div>
              <SearchSelect
                className="w-56"
                aria-label={t.warehouse}
                value={warehouseId}
                onChange={setWarehouseId}
                options={[{ value: '', label: t.allWarehouses }, ...(warehouses.data ?? []).map((row) => ({ value: row.id, label: row.name }))]}
              />
              <SearchSelect
                className="w-56"
                aria-label={t.category}
                value={categoryId}
                onChange={setCategoryId}
                options={[{ value: '', label: t.allCategories }, ...(categories.data ?? []).map((row) => ({ value: row.id, label: row.name }))]}
              />
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-2 px-6 pt-5">
              <p className="text-sm text-slate-600">{valuation.data?.asOf ? t.atEndOf(valuation.data.asOf) : t.live}</p>
              <p className="text-right">
                <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">{t.totalValue}</span>
                <span className="font-mono text-2xl font-bold text-slate-900" aria-live="polite">
                  {formatMoney(valuation.data?.totalValue ?? '0.00')} RWF
                </span>
              </p>
            </div>

            <div className="p-2">
              {valuation.isLoading && <LoadingState />}
              {valuation.isError && <ErrorState message={valuation.error.message} onRetry={() => void valuation.refetch()} />}
              {valuation.data && rows.length === 0 && <EmptyState message={t.empty} />}
              {rows.length > 0 && (
                <div className={clsx('overflow-x-auto transition-opacity', valuation.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.itemCd}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.name}</th>
                        <th scope="col" className="px-4 py-3">{t.columns.category}</th>
                        {multiWarehouse && <th scope="col" className="px-4 py-3">{t.columns.warehouse}</th>}
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.qty}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.avgCost}</th>
                        <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.value}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={`${row.itemId}:${row.warehouseId}`} className="border-b border-slate-100 last:border-0">
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700">{row.itemCd}</td>
                          <td className="max-w-[280px] truncate px-4 py-3 font-medium text-slate-900">{row.name}</td>
                          <td className="px-4 py-3 text-slate-600">{row.categoryName ?? '—'}</td>
                          {multiWarehouse && <td className="px-4 py-3">{row.warehouseName}</td>}
                          <td className={clsx('whitespace-nowrap px-4 py-3 text-right font-mono', row.qty.startsWith('-') ? 'text-red-700' : 'text-slate-900')}>{formatQty(row.qty)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-700">{formatMoney(row.avgCost)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-slate-900">{formatMoney(row.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 font-semibold">
                        <th scope="row" colSpan={multiWarehouse ? 6 : 5} className="px-4 py-3 text-right text-slate-700">{common.total}</th>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-slate-900">{formatMoney(valuation.data?.totalValue ?? '0.00')}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </Can>
  );
}
