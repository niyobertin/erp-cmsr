import { Download, FileText, Printer, RefreshCw } from 'lucide-react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { useState } from 'react';
import { ApiClientError, XZ_READ_PERMISSIONS, XZ_WRITE_PERMISSIONS, toKigaliIsoDate, type ZReportDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Dialog } from '../../components/ui/Popover.js';
import { Tabs } from '../../components/ui/Tabs.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { downloadFile } from '../../lib/download.js';
import { toQueryString } from '../inventory/api.js';
import { useAuth } from '../auth/useAuth.js';
import { Pager } from '../inventory/parts.js';
import { useCreateZReport, usePrintXReport, useXReport, useZReports } from './api.js';
import { formatMoney } from './format.js';
import { XzPaper } from './PaperReports.js';

const t = en.dailyReports;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
const stamp = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

/** Opens the browser print dialog for just the report text. */
function printText(text: string) {
  const frame = window.open('', '_blank', 'width=420,height=640');
  if (!frame) return;
  frame.document.write(`<pre style="font-family:monospace;font-size:12px;white-space:pre">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`);
  frame.document.close();
  frame.focus();
  frame.print();
}

function DayInput({ label, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (day: string) => void }) {
  return (
    <label className="block text-xs font-medium text-ink-label">
      {label}
      <input type="date" className="field-input mt-1 w-44" value={value} min={min || undefined} max={max || undefined} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

/** Reports › X / Z reports (CMSR-76, T20): the day so far, closing the day, and the numbered Z history. */
export function DailyReportsPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const canWrite = usePermission(XZ_WRITE_PERMISSIONS);
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<ZReportDto | null>(null);
  const today = toKigaliIsoDate();
  const [tab, setTab] = useState<'x' | 'z'>('x');
  // The X report opens on today, so that yesterday's receipts left after its Z do not show as today's.
  const [xRange, setXRange] = useState({ from: today, to: today });
  const [zRange, setZRange] = useState({ from: '', to: '' });
  const xValid = xRange.from !== '' && xRange.to !== '' && xRange.from <= xRange.to;
  const zValid = !zRange.from || !zRange.to || zRange.from <= zRange.to;
  const x = useXReport(xRange, xValid);
  const zs = useZReports(page, zValid ? zRange : { from: '', to: '' });
  const filterZ = (range: { from: string; to: string }) => {
    setZRange(range);
    setPage(1);
  };
  const createZ = useCreateZReport();
  const printX = usePrintXReport();
  const pdf = async (path: string, name: string) => {
    try {
      await downloadFile(path, name);
    } catch (caught) {
      toast.error(t.pdfError(errorText(caught)));
    }
  };

  const closeDay = async () => {
    const ok = await confirm({ title: t.z.confirmTitle, message: t.z.confirmMessage, confirmLabel: t.z.confirm });
    if (!ok) return;
    try {
      const made = await createZ.mutateAsync();
      toast.success(t.z.created(made.reportNo));
      setViewing(made);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  const onPrintX = async () => {
    try {
      const done = await printX.mutateAsync(xRange);
      toast.success(t.x.printed);
      printText(done.printedText);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={XZ_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<FileText className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={
            canWrite && activeBranchId ? (
              <Button size="lg" onClick={() => void closeDay()} disabled={createZ.isPending}>
                {createZ.isPending ? t.z.creating : t.z.create}
              </Button>
            ) : undefined
          }
        />
        {!activeBranchId ? (
          <EmptyState message={t.noBranch} />
        ) : (
          <>
            <Tabs label={t.title} value={tab} onChange={setTab} tabs={[{ value: 'x', label: t.x.title }, { value: 'z', label: t.z.title }]} />
            {tab === 'x' && (
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">{t.x.title}</h2>
                <span className="ml-auto flex gap-2">
                  <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void x.refetch()} disabled={x.isFetching}>
                    {t.x.refresh}
                  </Button>
                  <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => void pdf(`/api/v1/reports/x?${toQueryString({ ...xRange, format: 'pdf' })}`, 'X_Report.pdf')} disabled={!x.data || !xValid}>
                    {t.pdf}
                  </Button>
                  {canWrite && (
                    <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => void onPrintX()} disabled={printX.isPending || !x.data || !xValid}>
                      {t.x.print}
                    </Button>
                  )}
                </span>
              </div>
              <div className="mb-3 flex flex-wrap items-end gap-3">
                <DayInput label={t.from} value={xRange.from} max={xRange.to || today} onChange={(from) => setXRange((range) => ({ ...range, from }))} />
                <DayInput label={t.to} value={xRange.to} min={xRange.from} max={today} onChange={(to) => setXRange((range) => ({ ...range, to }))} />
              </div>
              {x.isLoading && <LoadingState />}
              {x.isError && <ErrorState message={x.error.message} onRetry={() => void x.refetch()} />}
              {x.data && (
                <>
                  <p className="mb-3 text-sm text-slate-600">
                    {t.summary.sales}: <strong className="font-mono">{formatMoney(x.data.data.nsTotal)}</strong> ({t.summary.receipts(x.data.data.nsCount)}) · {t.summary.refunds}:{' '}
                    <strong className="font-mono">{formatMoney(x.data.data.nrTotal)}</strong> ({t.summary.receipts(x.data.data.nrCount)})
                    {x.data.data.incompleteSales > 0 ? ` · ${t.summary.incomplete(x.data.data.incompleteSales)}` : ''}
                  </p>
                  <XzPaper data={x.data.data} />
                </>
              )}
            </Card>
            )}

            {tab === 'z' && (
            <Card className="overflow-hidden p-2">
              <div className="flex flex-wrap items-end gap-3 px-2 py-2">
                <h2 className="mr-auto text-base font-semibold text-slate-900">{t.z.title}</h2>
                <DayInput label={t.from} value={zRange.from} max={zRange.to || today} onChange={(from) => filterZ({ ...zRange, from })} />
                <DayInput label={t.to} value={zRange.to} min={zRange.from} max={today} onChange={(to) => filterZ({ ...zRange, to })} />
              </div>
              {zs.isLoading && <LoadingState />}
              {zs.isError && <ErrorState message={zs.error.message} onRetry={() => void zs.refetch()} />}
              {zs.data?.data.length === 0 && <EmptyState message={zRange.from || zRange.to ? t.z.noneInRange : t.z.empty} />}
              {zs.data && zs.data.data.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <caption className="sr-only">{t.z.title}</caption>
                    <thead>
                      <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                        <th scope="col" className="rounded-l-lg px-4 py-3">{t.z.columns.no}</th>
                        <th scope="col" className="px-4 py-3">{t.z.columns.from}</th>
                        <th scope="col" className="px-4 py-3">{t.z.columns.to}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.z.columns.sales}</th>
                        <th scope="col" className="px-4 py-3 text-right">{t.z.columns.receipts}</th>
                        <th scope="col" className="px-4 py-3">{t.z.columns.by}</th>
                        <th scope="col" className="rounded-r-lg px-4 py-3 text-right">{t.z.columns.actions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {zs.data.data.map((row) => (
                        <tr key={row.id} className="border-b border-slate-100 last:border-0">
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">#{row.reportNo}</td>
                          <td className="px-4 py-3">{stamp(row.periodFrom)}</td>
                          <td className="px-4 py-3">{stamp(row.periodTo)}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatMoney(row.data.nsTotal)}</td>
                          <td className="px-4 py-3 text-right font-mono">{row.data.nsCount}</td>
                          <td className="px-4 py-3">{row.createdBy}</td>
                          <td className="px-4 py-3 text-right">
                            <RowMenu
                              label={en.common.actions}
                              items={[
                                { label: t.z.view, onSelect: () => setViewing(row) },
                                { label: `${t.pdf} #${row.reportNo}`, icon: <Download className="h-4 w-4" />, onSelect: () => void pdf(`/api/v1/reports/z/${row.reportNo}?format=pdf`, `Z_Report_${row.reportNo}.pdf`) },
                              ]}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Pager page={page} pageSize={25} total={zs.data.total} onPage={setPage} />
                </div>
              )}
            </Card>
            )}
          </>
        )}
      </div>
      <Dialog open={viewing !== null} onClose={() => setViewing(null)} title={viewing ? t.z.detailTitle(viewing.reportNo) : undefined} className="max-w-4xl">
        {viewing && (
          <div className="space-y-3 p-5">
            <div className="max-h-[65vh] overflow-auto">
              <XzPaper data={{ ...viewing.data, reportNo: viewing.reportNo }} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setViewing(null)}>
                {t.close}
              </Button>
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => void pdf(`/api/v1/reports/z/${viewing.reportNo}?format=pdf`, `Z_Report_${viewing.reportNo}.pdf`)}>
                {t.pdf}
              </Button>
              <Button icon={<Printer className="h-4 w-4" />} onClick={() => printText(viewing.printedText)}>
                {t.print}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </Can>
  );
}
