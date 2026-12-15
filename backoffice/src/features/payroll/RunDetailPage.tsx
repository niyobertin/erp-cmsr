import { AlertTriangle, Download } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PAYROLL_APPROVE_PERMISSIONS, PAYROLL_READ_PERMISSIONS, PAYROLL_WRITE_PERMISSIONS, type PayslipDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { Button } from '../../components/ui/Button.js';
import { Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { Dialog } from '../../components/ui/Popover.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { downloadFile } from '../../lib/download.js';
import { money } from '../accounting/ChartOfAccountsPage.js';
import { useBankAccounts } from '../payments/api.js';
import { useApproveRun, useMarkPaid, useRun, useUpdatePayslip } from './api.js';
import { RunStatus, errorText } from './RunsPage.js';

const t = en.payroll.run;

/** Payroll › Run: payslips with totals, adjust while a draft, approve and mark paid. */
export function RunDetailPage() {
  const { id = '' } = useParams();
  const run = useRun(id);
  const canWrite = usePermission(PAYROLL_WRITE_PERMISSIONS);
  const canApprove = usePermission(PAYROLL_APPROVE_PERMISSIONS);
  const approve = useApproveRun();
  const toast = useToast();
  const confirm = useConfirm();
  const [slip, setSlip] = useState<PayslipDto | null>(null);
  const [paying, setPaying] = useState(false);
  const data = run.data;

  const download = async (path: string, name: string) => {
    try {
      await downloadFile(path, name);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  const doApprove = async () => {
    if (!(await confirm({ title: t.approveTitle, message: t.approveBody, confirmLabel: t.approve, danger: false }))) return;
    try {
      await approve.mutateAsync(id);
      toast.success(t.approved);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={PAYROLL_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <Link to="/payroll/runs" className="text-sm text-brand-700 hover:underline">← {t.back}</Link>
        {run.isLoading && <LoadingState />}
        {run.isError && <ErrorState message={run.error.message} />}
        {data && (
          <>
            <PageHeader
              title={t.title(data.period)}
              description={`${data.employees} ${en.payroll.runs.employees.toLowerCase()}`}
              actions={
                <span className="flex flex-wrap items-center gap-2">
                  <RunStatus status={data.status} />
                  <Button variant="secondary" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => void download(`/api/v1/payroll/runs/${id}/payslips.pdf`, `payslips-${data.period}.pdf`)}>{t.downloadAll}</Button>
                  <Button variant="secondary" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => void download(`/api/v1/payroll/runs/${id}/summary.xls`, `payroll-summary-${data.period}.xls`)}>{t.summary}</Button>
                  {canApprove && data.status === 'DRAFT' && <Button onClick={() => void doApprove()} disabled={approve.isPending}>{t.approve}</Button>}
                  {canApprove && data.status === 'APPROVED' && <Button onClick={() => setPaying(true)}>{t.pay}</Button>}
                </span>
              }
            />
            {!data.ratesVerified && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{en.payroll.verifyBanner}</span>
              </div>
            )}
            <Card className="overflow-x-auto">
              <table aria-label={t.title(data.period)} className="w-full min-w-[860px] text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="px-4 py-3">{t.employee}</th><th className="px-3 py-3 text-right">{t.base}</th><th className="px-3 py-3 text-right">{t.gross}</th><th className="px-3 py-3 text-right">{t.totalDeductions}</th><th className="px-3 py-3 text-right">{t.net}</th><th className="px-3 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {data.payslips.map((s) => (
                    <tr key={s.id} className="border-b border-slate-100">
                      <td className="px-4 py-3 font-medium">{s.employeeName}<span className="block text-xs font-normal text-slate-500">{s.position}</span></td>
                      <td className="px-3 py-3 text-right font-mono">{money(s.baseSalary)}</td>
                      <td className="px-3 py-3 text-right font-mono">{money(s.gross)}</td>
                      <td className="px-3 py-3 text-right font-mono">{money(s.totalDeductions)}</td>
                      <td className="px-3 py-3 text-right font-mono font-semibold">{money(s.netPay)}</td>
                      <td className="px-3 py-3 text-right"><RowMenu label={en.common.actions} items={[{ label: t.payslip, onSelect: () => setSlip(s) }, { label: t.pdf, onSelect: () => void download(`/api/v1/payroll/payslips/${s.id}.pdf`, `payslip-${s.period}.pdf`) }]} /></td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold">
                    <td className="px-4 py-3">{t.totals}</td><td />
                    <td className="px-3 py-3 text-right font-mono">{money(data.totals.gross)}</td>
                    <td className="px-3 py-3 text-right font-mono">{money(data.totals.totalDeductions)}</td>
                    <td className="px-3 py-3 text-right font-mono">{money(data.totals.net)}</td><td />
                  </tr>
                </tbody>
              </table>
            </Card>
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-slate-800">{t.deductions}</h2>
              <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {[...Object.entries(data.totals.deductions), ...Object.entries(data.totals.employer)].map(([code, amount]) => (
                  <div key={code} className="flex justify-between gap-4"><dt className="text-slate-600">{codeLabel(code)}</dt><dd className="font-mono">{money(amount)}</dd></div>
                ))}
                <div className="flex justify-between gap-4 font-semibold"><dt>{t.employer}</dt><dd className="font-mono">{money(data.totals.totalEmployer)}</dd></div>
              </dl>
            </Card>
            {slip && (() => {
              const fresh = data.payslips.find((s) => s.id === slip.id) ?? slip;
              return <PayslipDrawer key={fresh.id} runId={id} slip={fresh} editable={canWrite && data.status === 'DRAFT'} onClose={() => setSlip(null)} onDownload={() => void download(`/api/v1/payroll/payslips/${fresh.id}.pdf`, `payslip-${fresh.period}.pdf`)} />;
            })()}
            {paying && <PayDialog id={id} onClose={() => setPaying(false)} />}
          </>
        )}
      </div>
    </Can>
  );
}

const codeLabel = (code: string) => ({ PAYE: 'PAYE', RSSB_PENSION_EE: 'RSSB pension', RSSB_MATERNITY_EE: 'RSSB maternity', CBHI: 'CBHI', OTHER: en.payroll.run.otherDeduction, RSSB_PENSION_ER: 'RSSB pension (employer)', RSSB_MATERNITY_ER: 'RSSB maternity (employer)' } as Record<string, string>)[code] ?? code;

function PayslipDrawer({ runId, slip, editable, onClose, onDownload }: { runId: string; slip: PayslipDto; editable: boolean; onClose: () => void; onDownload: () => void }) {
  const update = useUpdatePayslip();
  const toast = useToast();
  const [values, setValues] = useState({ allowances: slip.allowances, overtime: slip.overtime, otherDeduction: slip.otherDeduction, unpaidDays: slip.unpaidDays });
  const [error, setError] = useState<string | null>(null);
  const num = (key: keyof typeof values) => (event: { target: { value: string } }) => setValues({ ...values, [key]: event.target.value.replace(/[^0-9.]/g, '') });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await update.mutateAsync({ runId, payslipId: slip.id, allowances: Number(values.allowances || 0), overtime: Number(values.overtime || 0), otherDeduction: Number(values.otherDeduction || 0), unpaidDays: Number(values.unpaidDays || 0) });
      toast.success(t.saved);
    } catch (caught) {
      setError(errorText(caught));
    }
  };
  const line = (label: string, value: string, bold = false) => <div key={label} className={`flex justify-between gap-4 py-1 text-sm ${bold ? 'font-semibold' : ''}`}><span>{label}</span><span className="font-mono">{money(value)}</span></div>;
  return (
    <Drawer open onClose={onClose} title={`${t.payslip} · ${slip.employeeName}`}>
      <div className="space-y-5 p-5">
        <div>
          {line(t.base, slip.baseSalary)}
          {Number(slip.allowances) > 0 && line(t.allowances, slip.allowances)}
          {Number(slip.overtime) > 0 && line(t.overtime, slip.overtime)}
          {line(t.gross, slip.gross, true)}
        </div>
        <div className="border-t border-slate-100 pt-3">
          {slip.deductions.map((l) => line(l.label, l.amount))}
          {line(t.totalDeductions, slip.totalDeductions, true)}
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2">{line(t.net, slip.netPay, true)}</div>
        <div className="border-t border-slate-100 pt-3 text-slate-600">
          <p className="text-xs font-medium">{t.employerPart}</p>
          {slip.employerContributions.map((l) => line(l.label, l.amount))}
        </div>
        <Button variant="secondary" size="sm" icon={<Download className="h-4 w-4" />} onClick={onDownload}>{t.pdf}</Button>
        {editable ? (
          <form onSubmit={(event) => void submit(event)} className="space-y-3 border-t border-slate-100 pt-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label={t.allowances}><input className="field-input text-right" inputMode="decimal" value={values.allowances} onChange={num('allowances')} /></Field>
              <Field label={t.overtime}><input className="field-input text-right" inputMode="decimal" value={values.overtime} onChange={num('overtime')} /></Field>
              <Field label={t.otherDeduction}><input className="field-input text-right" inputMode="decimal" value={values.otherDeduction} onChange={num('otherDeduction')} /></Field>
              <Field label={t.unpaidDays}><input className="field-input text-right" inputMode="decimal" value={values.unpaidDays} onChange={num('unpaidDays')} /></Field>
            </div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <Button type="submit" disabled={update.isPending}>{t.save}</Button>
          </form>
        ) : <p className="border-t border-slate-100 pt-4 text-xs text-slate-500">{t.locked}</p>}
      </div>
    </Drawer>
  );
}

function PayDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const banks = useBankAccounts();
  const pay = useMarkPaid();
  const toast = useToast();
  const [bankAccountId, setBank] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setError(null);
    try {
      await pay.mutateAsync({ id, bankAccountId: bankAccountId || null, methodCd: bankAccountId ? '04' : '01' });
      toast.success(t.paid);
      onClose();
    } catch (caught) {
      setError(errorText(caught));
    }
  };
  return (
    <Dialog open onClose={onClose} title={t.payTitle}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-slate-600">{t.payBody}</p>
        <SearchSelect aria-label={t.bank} value={bankAccountId} onChange={setBank} options={[{ value: '', label: t.cash }, ...(banks.data ?? []).filter((b) => b.active).map((b) => ({ value: b.id, label: b.name }))]} />
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>{en.hr.form.cancel}</Button>
          <Button disabled={pay.isPending} onClick={() => void submit()}>{t.pay}</Button>
        </div>
      </div>
    </Dialog>
  );
}
