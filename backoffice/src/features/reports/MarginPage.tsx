import clsx from 'clsx';
import { Download, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { REPORT_READ_PERMISSIONS, addDaysIso, toKigaliIsoDate, type MarginGrouping } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { downloadCsv, toCsv } from '../inventory/csv.js';
import { formatQty } from '../inventory/format.js';
import { useMarginReport } from './api.js';
import { formatMoney } from './format.js';

const t = en.costingReports.margin;
const common = en.costingReports.common;

/** Reports > Margin (CMSR-48): net sales − COGS at weighted-average cost, by item or category. */
export function MarginPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const today = toKigaliIsoDate();
  const [from, setFrom] = useState(addDaysIso(today, -29));
  const [to, setTo] = useState(today);
  const [groupBy, setGroupBy] = useState<MarginGrouping>('category');
  const validRange = from !== '' && to !== '' && from <= to;
  const report = useMarginReport({ from, to, groupBy }, validRange);
  const rows = report.data?.rows ?? [];
  const label = (value: string) => (value === 'Uncategorised' ? t.uncategorised : value);
  const largest = rows.reduce((max, row) => Math.max(max, Math.abs(Number(row.netSales))), 0);

  const exportCsv = () => {
    const body = rows.map((row) => [label(row.label), row.itemCd ?? '', row.qty, row.netSales, row.cogs, row.margin, row.marginPct ?? '']);
    const totals = report.data?.totals;
    downloadCsv(
      `margin-${from}-${to}.csv`,
      toCsv([t.csvHeader, ...body, [common.total, '', '', totals?.netSales ?? '', totals?.cogs ?? '', totals?.margin ?? '', totals?.marginPct ?? '']]),
    );
    toast.success(common.exported(body.length));
  };

  return (
    <Can permission={REPORT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<TrendingUp className="h-8 w-8" />}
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
              <label htmlFor="margin-from" className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                {t.from}
                <input id="margin-from" type="date" className="field-input w-44" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
              </label>
              <label htmlFor="margin-to" className="flex flex-col gap-1 text-sm font-medium text-slate-700">
                {t.to}
                <input id="margin-to" type="date" className="field-input w-44" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
              </label>
              <fieldset className="flex flex-col gap-1">
                <legend className="text-sm font-medium text-slate-700">{t.groupBy}</legend>
                <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
                  {(['category', 'item'] as const).map((value) => (
                    <label key={value} className={clsx('cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium focus-within:ring-2 focus-within:ring-brand-500', groupBy === value ? 'bg-brand-600 text-white' : 'text-slate-700')}>
                      <input type="radio" name="margin-group" className="sr-only" value={value} checked={groupBy === value} onChange={() => setGroupBy(value)} />
                      {value === 'item' ? t.byItem : t.byCategory}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            {!validRange && (
              <p role="alert" className="mx-4 mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{t.invalidRange}</p>
            )}

            {report.data && rows.length > 0 && (
              <dl className="grid gap-4 px-6 pt-5 sm:grid-cols-4">
                {(
                  [
                    [t.columns.netSales, formatMoney(report.data.totals.netSales)],
                    [t.columns.cogs, formatMoney(report.data.totals.cogs)],
                    [t.columns.margin, formatMoney(report.data.totals.margin)],
                    [t.columns.marginPct, report.data.totals.marginPct ? `${report.data.totals.marginPct} %` : '—'],
                  ] as const
                ).map(([name, value]) => (
                  <div key={name}>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{name}</dt>
                    <dd className="font-mono text-xl font-bold text-slate-900">{value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {groupBy === 'category' && rows.length > 0 && (
              <figure className="px-6 pt-6">
                <figcaption className="text-sm font-semibold text-slate-800">
                  {t.chartTitle} <span className="font-normal text-slate-500">— {t.chartHint}</span>
                </figcaption>
                <ul className="mt-3 space-y-2">
                  {rows.map((row) => {
                    const sales = Math.abs(Number(row.netSales));
                    const width = largest > 0 ? (sales / largest) * 100 : 0;
                    const marginShare = sales > 0 ? Math.max(0, Math.min(100, (Number(row.margin) / sales) * 100)) : 0;
                    return (
                      <li key={row.key ?? 'none'} className="grid grid-cols-[minmax(8rem,14rem)_1fr_auto] items-center gap-3 text-sm">
                        <span className="truncate text-slate-700">{label(row.label)}</span>
                        <span className="h-4 rounded bg-brand-100" style={{ width: `${width}%` }} aria-hidden>
                          <span className="block h-4 rounded bg-brand-600" style={{ width: `${marginShare}%` }} />
                        </span>
                        <span className="whitespace-nowrap font-mono text-slate-700">
                          {formatMoney(row.margin)} ({row.marginPct ?? '—'} %)
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </figure>
            )}

            <div className="p-2">
              {validRange && report.isLoading && <LoadingState />}
              {report.isError && <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />}
              {validRange && report.data && rows.length === 0 && <EmptyState message={t.empty} />}
              {rows.length > 0 && (
                <div className={clsx('overflow-x-auto transition-opacity', report.isPlaceholderData && 'opacity-60')}>
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <caption className="sr-only">{t.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                        <th scope="col" className="rounded-l-lg px-4 py-3">{t.columns.label}</th>
                        {groupBy === 'item' && <th scope="col" className="px-4 py-3">{t.columns.itemCd}</th>}
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.qty}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.netSales}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.cogs}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.columns.margin}</th>
                        <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.columns.marginPct}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.key ?? 'none'} className="border-b border-slate-100 last:border-0">
                          <td className="max-w-[280px] truncate px-4 py-3 font-medium text-slate-900">{label(row.label)}</td>
                          {groupBy === 'item' && <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-brand-700">{row.itemCd}</td>}
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{formatQty(row.qty)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{formatMoney(row.netSales)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{formatMoney(row.cogs)}</td>
                          <td className={clsx('whitespace-nowrap px-4 py-3 text-right font-mono font-semibold', row.margin.startsWith('-') ? 'text-red-700' : 'text-slate-900')}>{formatMoney(row.margin)}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-mono">{row.marginPct ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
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
