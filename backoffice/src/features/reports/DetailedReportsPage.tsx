import clsx from 'clsx';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiClientError, DETAILED_REPORT_KINDS, DETAILED_REPORT_PERMISSIONS, addDaysIso, toKigaliIsoDate, type DetailedReportKind } from '@cmsr/shared';
import { Can } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { useToast } from '../../components/ui/feedback.js';
import { Tabs } from '../../components/ui/Tabs.js';
import { en } from '../../i18n/en.js';
import { useDebouncedValue } from '../../lib/useDebouncedValue.js';
import { useAuth } from '../auth/useAuth.js';
import { PullStatusBar } from '../purchases/PullStatusBar.js';
import { toQueryString } from '../inventory/api.js';
import { downloadDetailedReport, useDetailedReport, useReportSheet } from './api.js';
import { ListPaper } from './PaperReports.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';

const t = en.detailedReports;
const NO_DATES: DetailedReportKind[] = ['items'];
/** The kinds that print on an RRA template; they open as they print. */
const ON_PAPER: DetailedReportKind[] = ['sales', 'purchases', 'imports'];
const SEARCHABLE: DetailedReportKind[] = ['sales', 'purchases', 'items', 'imports'];

/** Reports › Detailed reports (CMSR-78, T26): one table for every kind, exportable to CSV, Excel and PDF. */
export function DetailedReportsPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const today = toKigaliIsoDate();
  const [kind, setKind] = useState<DetailedReportKind>('sales');
  const [from, setFrom] = useState(addDaysIso(today, -29));
  const [to, setTo] = useState(today);
  const [text, setText] = useState('');
  const [groupBy, setGroupBy] = useState('month');
  const q = useDebouncedValue(text.trim(), 300);
  useEffect(() => setText(''), [kind]);
  const filter = { from, to, ...(SEARCHABLE.includes(kind) && q ? { q } : {}), ...(kind === 'vat' ? { groupBy } : {}) };
  const valid = NO_DATES.includes(kind) || (from !== '' && to !== '' && from <= to);
  const report = useDetailedReport(kind, filter, valid);
  const data = report.data?.kind === kind ? report.data : undefined;
  const [view, setView] = useState<'paper' | 'table'>('paper');
  const paper = ON_PAPER.includes(kind) && view === 'paper';
  const sheet = useReportSheet(`/api/v1/reports/detailed/${kind}?${toQueryString({ ...filter, format: 'sheet' })}`, paper && valid);

  const download = async (format: 'csv' | 'xls' | 'pdf') => {
    try {
      await downloadDetailedReport(kind, filter, format);
      toast.success(t.exported(t.export[format]));
    } catch (caught) {
      toast.error(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    }
  };

  return (
    <Can permission={DETAILED_REPORT_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<FileSpreadsheet className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            <span className="flex gap-2">
              {(['csv', 'xls', 'pdf'] as const).map((format) => (
                <Button key={format} variant="secondary" icon={<Download className="h-4 w-4" />} disabled={!data || data.rows.length === 0} onClick={() => void download(format)}>
                  {t.export[format]}
                </Button>
              ))}
            </span>
          }
        />
        {activeBranchId && (kind === 'purchases' || kind === 'imports') && <PullStatusBar kind={kind} />}
        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 p-3" role="tablist" aria-label={t.title}>
              {DETAILED_REPORT_KINDS.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={kind === value}
                  onClick={() => setKind(value)}
                  className={clsx('rounded-control px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300', kind === value ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100')}
                >
                  {t.kinds[value]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
              {!NO_DATES.includes(kind) && (
                <>
                  <label className="block text-xs font-medium text-ink-label">
                    {t.from}
                    <input type="date" className="field-input mt-1 w-44" value={from} max={to || today} onChange={(event) => setFrom(event.target.value)} />
                  </label>
                  <label className="block text-xs font-medium text-ink-label">
                    {t.to}
                    <input type="date" className="field-input mt-1 w-44" value={to} min={from} max={today} onChange={(event) => setTo(event.target.value)} />
                  </label>
                </>
              )}
              {SEARCHABLE.includes(kind) && (
                <label className="block text-xs font-medium text-ink-label">
                  {t.search}
                  <input className="field-input mt-1 w-56" placeholder={t.searchPlaceholder} value={text} onChange={(event) => setText(event.target.value)} />
                </label>
              )}
              {kind === 'vat' && (
                <label className="block text-xs font-medium text-ink-label">
                  {t.period}
                  <SearchSelect value={groupBy} onChange={setGroupBy} options={[{ value: 'month', label: t.month }, { value: 'day', label: t.day }]} aria-label={t.period} className="mt-1 w-36" />
                </label>
              )}
            </div>
            {ON_PAPER.includes(kind) && (
              <div className="border-b border-slate-100 p-3">
                <Tabs label={t.view.label} value={view} onChange={setView} tabs={[{ value: 'paper', label: t.view.paper }, { value: 'table', label: t.view.table }]} />
              </div>
            )}
            <div className="p-2">
              {paper && sheet.isError && <ErrorState message={sheet.error.message} onRetry={() => void sheet.refetch()} />}
              {paper && data && data.rows.length > 0 && sheet.data && <ListPaper sheet={sheet.data} />}
              {report.isLoading && <LoadingState />}
              {report.isError && <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />}
              {data && data.rows.length === 0 && <EmptyState message={t.empty} />}
              {!paper && data && data.truncated && <p className="px-3 py-2 text-xs text-amber-700">{t.truncated}</p>}
              {!paper && data && data.rows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[800px] text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                    <caption className="sr-only">{data.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                        {data.columns.map((column) => (
                          <th key={column.key} scope="col" className={clsx('px-3 py-3', column.align === 'right' && 'text-right')}>
                            {column.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row, index) => (
                        <tr key={index} className="border-b border-slate-100 last:border-0">
                          {data.columns.map((column) => (
                            <td key={column.key} className={clsx('px-3 py-2', column.align === 'right' && 'text-right font-mono')}>
                              {row[column.key] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    {data.totals && (
                      <tfoot>
                        <tr className="bg-slate-50 font-semibold text-slate-900">
                          {data.columns.map((column, index) => (
                            <td key={column.key} className={clsx('px-3 py-3', column.align === 'right' && 'text-right font-mono')}>
                              {index === 0 ? t.total : (data.totals![column.key] ?? '')}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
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
