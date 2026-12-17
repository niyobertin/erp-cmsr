import { BarChart3, Download } from 'lucide-react';
import { useState } from 'react';
import { XZ_READ_PERMISSIONS, addDaysIso, toKigaliIsoDate, type PluGrouping } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { downloadFile } from '../../lib/download.js';
import { useToast } from '../../components/ui/feedback.js';
import { Tabs } from '../../components/ui/Tabs.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { downloadCsv, toCsv } from '../inventory/csv.js';
import { formatQty } from '../inventory/format.js';
import { usePluReport, useReportSheet } from './api.js';
import { formatMoney } from './format.js';
import { ListPaper } from './PaperReports.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';

const t = en.pluReport;

/** Reports › PLU report (CMSR-77, T21): quantity and amount sold per item or category, with the stock left. */
export function PluReportPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const today = toKigaliIsoDate();
  const [from, setFrom] = useState(addDaysIso(today, -6));
  const [to, setTo] = useState(today);
  const [groupBy, setGroupBy] = useState<PluGrouping>('item');
  const [view, setView] = useState<'paper' | 'table'>('paper');
  const valid = from !== '' && to !== '' && from <= to;
  const report = usePluReport({ from, to, groupBy }, valid);
  const rows = report.data?.rows ?? [];
  const sheet = useReportSheet(`/api/v1/reports/plu?from=${from}&to=${to}&groupBy=${groupBy}&format=sheet`, valid && view === 'paper');
  const name = (value: string) => (value === 'Uncategorised' ? t.uncategorised : value);

  const exportCsv = () => {
    if (!report.data) return;
    downloadCsv(
      `plu-${from}-${to}.csv`,
      toCsv([
        t.csvHeader,
        ...rows.map((row) => [row.itemCd ?? '', name(row.name), row.categoryName ?? '', row.unitPrice ?? '', row.taxTyCd ?? '', row.taxRate ?? '', row.qtySold, row.qtyRefunded, row.netQty, row.amount, row.remainingStock ?? '']),
      ]),
    );
    toast.success(`${rows.length}`);
  };

  const exportPdf = async () => {
    try {
      await downloadFile(`/api/v1/reports/plu?from=${from}&to=${to}&groupBy=${groupBy}&format=pdf`, `PLU_${from}_${to}.pdf`);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={XZ_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<BarChart3 className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            <>
              <Button size="lg" variant="secondary" icon={<Download className="h-5 w-5" />} disabled={rows.length === 0} onClick={exportCsv}>
                {t.exportCsv}
              </Button>
              <Button size="lg" variant="secondary" icon={<Download className="h-5 w-5" />} disabled={rows.length === 0} onClick={() => void exportPdf()}>
                {t.exportPdf}
              </Button>
            </>
          }
        />
        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
              <label className="block text-xs font-medium text-ink-label">
                {t.from}
                <input type="date" className="field-input mt-1 w-44" value={from} max={to || today} onChange={(event) => setFrom(event.target.value)} />
              </label>
              <label className="block text-xs font-medium text-ink-label">
                {t.to}
                <input type="date" className="field-input mt-1 w-44" value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} />
              </label>
              <label className="block text-xs font-medium text-ink-label">
                {t.groupBy}
                <SearchSelect value={groupBy} onChange={(next) => setGroupBy(next as PluGrouping)} options={[{ value: 'item', label: t.item }, { value: 'category', label: t.category }]} aria-label={t.groupBy} className="mt-1 w-40" />
              </label>
            </div>
            <div className="border-b border-slate-100 p-3">
              <Tabs label={t.view.label} value={view} onChange={setView} tabs={[{ value: 'paper', label: t.view.paper }, { value: 'table', label: t.view.table }]} />
            </div>
            <div className="p-2">
              {view === 'paper' && sheet.isError && <ErrorState message={sheet.error.message} onRetry={() => void sheet.refetch()} />}
              {view === 'paper' && rows.length > 0 && sheet.data && <ListPaper sheet={sheet.data} />}
              {report.isLoading && <LoadingState />}
              {report.isError && <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />}
              {report.data && rows.length === 0 && <EmptyState message={t.empty} />}
              {view === 'table' && rows.length > 0 && report.data && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                        {groupBy === 'item' && <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.code}</th>}
                        <th scope="col" className="px-4 py-3">{t.columns.name}</th>
                        {groupBy === 'item' && <th scope="col" className="px-4 py-3 text-right">{t.columns.unitPrice}</th>}
                        {groupBy === 'item' && <th scope="col" className="px-4 py-3 text-right">{t.columns.taxRate}</th>}
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.sold}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.refunded}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.net}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.amount}</th>
                        <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.stock}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.key ?? 'none'} className="border-b border-slate-100 last:border-0">
                          {groupBy === 'item' && <td className="px-4 py-3 font-mono text-xs text-slate-600">{row.itemCd}</td>}
                          <td className="px-4 py-3 font-medium text-slate-800">{name(row.name)}</td>
                          {groupBy === 'item' && <td className="px-4 py-3 text-right font-mono">{row.unitPrice ? `${formatMoney(row.unitPrice)}${row.priceVaries ? ' (avg)' : ''}` : ''}</td>}
                          {groupBy === 'item' && (
                            <td className="px-4 py-3 text-right font-mono">
                              {row.taxTyCd} {row.taxRate ? `${Number(row.taxRate)}%` : ''}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right font-mono">{formatQty(row.qtySold)}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatQty(row.qtyRefunded)}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatQty(row.netQty)}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatMoney(row.amount)}</td>
                          <td className="px-4 py-3 text-right font-mono">{row.remainingStock === null ? '—' : formatQty(row.remainingStock)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 font-semibold text-slate-900">
                        <td className="px-4 py-3" colSpan={groupBy === 'item' ? 4 : 1}>
                          {t.total}
                        </td>
                        <td className="px-4 py-3 text-right font-mono">{formatQty(report.data.totals.qtySold)}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatQty(report.data.totals.qtyRefunded)}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatQty(report.data.totals.netQty)}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatMoney(report.data.totals.amount)}</td>
                        <td />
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
