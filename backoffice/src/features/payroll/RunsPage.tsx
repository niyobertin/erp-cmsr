import { Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiClientError, PAYROLL_READ_PERMISSIONS, PAYROLL_WRITE_PERMISSIONS, toKigaliIsoDate } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Dialog } from '../../components/ui/Popover.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { money } from '../accounting/ChartOfAccountsPage.js';
import { useCreateRun, useRuns } from './api.js';

const t = en.payroll.runs;
export const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
const statusStyle: Record<string, string> = { DRAFT: 'bg-amber-50 text-amber-700', APPROVED: 'bg-sky-50 text-sky-700', PAID: 'bg-emerald-50 text-emerald-700' };
export const RunStatus = ({ status }: { status: string }) => <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${statusStyle[status] ?? ''}`}>{en.payroll.statuses[status]}</span>;

/** Payroll › Runs (CMSR-75). */
export function RunsPage() {
  const canWrite = usePermission(PAYROLL_WRITE_PERMISSIONS);
  const runs = useRuns();
  const create = useCreateRun();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState(toKigaliIsoDate(new Date()).slice(0, 7));
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    try {
      const run = await create.mutateAsync(period);
      toast.success(t.created(run.period));
      setOpen(false);
      navigate(`/payroll/runs/${run.id}`);
    } catch (caught) {
      setError(errorText(caught));
    }
  };
  return (
    <Can permission={PAYROLL_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Wallet className="h-8 w-8" />} title={t.title} description={t.intro} actions={canWrite && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>{t.create}</Button>} />
        <Card className="overflow-hidden p-2">
          {runs.isLoading && <LoadingState />}
          {runs.isError && <ErrorState message={runs.error.message} onRetry={() => void runs.refetch()} />}
          {runs.data?.length === 0 && <EmptyState message={t.empty} />}
          {runs.data && runs.data.length > 0 && (
            <div className="overflow-x-auto">
              <table aria-label={t.title} className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead><tr className="bg-slate-50 text-xs font-semibold text-slate-700"><th className="rounded-l-lg px-4 py-3">{t.period}</th><th className="px-3 py-3 text-right">{t.employees}</th><th className="px-3 py-3 text-right">{t.gross}</th><th className="px-3 py-3 text-right">{t.deductions}</th><th className="px-3 py-3 text-right">{t.net}</th><th className="rounded-r-lg px-3 py-3">{t.status}</th></tr></thead>
                <tbody>
                  {runs.data.map((run) => (
                    <tr key={run.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-3 font-medium"><Link className="text-brand-700 hover:underline" to={`/payroll/runs/${run.id}`}>{run.period}</Link></td>
                      <td className="px-3 py-3 text-right">{run.employees}</td>
                      <td className="px-3 py-3 text-right font-mono">{money(run.totals.gross)}</td>
                      <td className="px-3 py-3 text-right font-mono">{money(run.totals.totalDeductions)}</td>
                      <td className="px-3 py-3 text-right font-mono">{money(run.totals.net)}</td>
                      <td className="px-3 py-3"><RunStatus status={run.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {open && (
          <Dialog open onClose={() => setOpen(false)} title={t.create}>
            <div className="space-y-4 p-5">
              <label className="block text-xs font-medium text-ink-label">{t.period}
                <input type="month" className="field-input mt-1.5" value={period} onChange={(event) => setPeriod(event.target.value)} />
              </label>
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setOpen(false)}>{en.hr.form.cancel}</Button>
                <Button disabled={create.isPending || !period} onClick={() => void submit()}>{t.create}</Button>
              </div>
            </div>
          </Dialog>
        )}
      </div>
    </Can>
  );
}
