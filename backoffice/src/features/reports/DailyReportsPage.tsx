import { Download, FileText, Printer, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { ApiClientError, XZ_READ_PERMISSIONS, XZ_WRITE_PERMISSIONS, type ZReportDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Dialog } from '../../components/ui/Popover.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { downloadFile } from '../../lib/download.js';
import { useAuth } from '../auth/useAuth.js';
import { Pager } from '../inventory/parts.js';
import { useCreateZReport, usePrintXReport, useXReport, useZReports } from './api.js';
import { formatMoney } from './format.js';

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

/** Reports › X / Z reports (CMSR-76, T20): the day so far, closing the day, and the numbered Z history. */
export function DailyReportsPage() {
  const { activeBranchId } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const canWrite = usePermission(XZ_WRITE_PERMISSIONS);
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<ZReportDto | null>(null);
  const x = useXReport();
  const zs = useZReports(page);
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
      const done = await printX.mutateAsync();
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
            <Card className="p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">{t.x.title}</h2>
                <span className="ml-auto flex gap-2">
                  <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => void x.refetch()} disabled={x.isFetching}>
                    {t.x.refresh}
                  </Button>
                  <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={() => void pdf('/api/v1/reports/x?format=pdf', 'X_Report.pdf')} disabled={!x.data}>
                    {t.pdf}
                  </Button>
                  {canWrite && (
                    <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => void onPrintX()} disabled={printX.isPending || !x.data}>
                      {t.x.print}
                    </Button>
                  )}
                </span>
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
                  <pre className="max-h-96 overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-xs leading-5 text-slate-800" aria-label={t.x.title}>
                    {x.data.printedText}
                  </pre>
                </>
              )}
            </Card>

            <Card className="overflow-hidden p-2">
              <h2 className="px-2 py-2 text-base font-semibold text-slate-900">{t.z.title}</h2>
              {zs.isLoading && <LoadingState />}
              {zs.isError && <ErrorState message={zs.error.message} onRetry={() => void zs.refetch()} />}
              {zs.data?.data.length === 0 && <EmptyState message={t.z.empty} />}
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
                            <span className="inline-flex gap-1.5">
                              <Button size="sm" variant="secondary" onClick={() => setViewing(row)}>
                                {t.z.view}
                              </Button>
                              <Button size="sm" variant="secondary" icon={<Download className="h-4 w-4" />} aria-label={`${t.pdf} #${row.reportNo}`} onClick={() => void pdf(`/api/v1/reports/z/${row.reportNo}?format=pdf`, `Z_Report_${row.reportNo}.pdf`)}>
                                PDF
                              </Button>
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <Pager page={page} pageSize={25} total={zs.data.total} onPage={setPage} />
                </div>
              )}
            </Card>
          </>
        )}
      </div>
      <Dialog open={viewing !== null} onClose={() => setViewing(null)} title={viewing ? t.z.detailTitle(viewing.reportNo) : undefined} className="max-w-xl">
        {viewing && (
          <div className="space-y-3 p-5">
            <pre className="max-h-[60vh] overflow-auto rounded-lg bg-slate-50 p-3 font-mono text-xs leading-5 text-slate-800">{viewing.printedText}</pre>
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
