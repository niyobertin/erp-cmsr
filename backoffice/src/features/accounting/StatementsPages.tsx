import { Download, FileBarChart, Lock } from 'lucide-react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { useState, type ReactNode } from 'react';
import { FINANCE_READ_PERMISSIONS, FINANCE_WRITE_PERMISSIONS, toKigaliIsoDate, type PlRowDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAuth } from '../auth/useAuth.js';
import { downloadStatement, useBalanceSheet, useClosePeriod, usePeriods, useProfitLoss, useTrialBalance, type StatementKind } from './api.js';
import { day, money } from './ChartOfAccountsPage.js';

const t = en.accounting.statements;
const errorText = (caught: unknown) => (caught instanceof Error ? caught.message : en.common.error);

/** The branch picker: the user's own branches, or all of them when the user can see every one (consolidated). */
function useBranchChoice() {
  const { user, activeBranchId } = useAuth();
  const [branchId, setBranchId] = useState<string>(activeBranchId ?? '');
  const options = [
    { value: '', label: t.consolidated },
    ...(user?.branchIds ?? []).map((id) => {
      const branch = user?.branches?.find((b) => b.id === id);
      return { value: id, label: branch?.name ? `${branch.name}${branch.bhfId ? ` · ${branch.bhfId}` : ''}` : id };
    }),
  ];
  return { branchId, setBranchId, options };
}

function StatementFrame({ kind, title, intro, params, filters, children }: { kind: StatementKind; title: string; intro: string; params: Record<string, string | undefined>; filters: ReactNode; children: ReactNode }) {
  const toast = useToast();
  const exportAs = async (format: 'csv' | 'xls' | 'pdf') => {
    try {
      await downloadStatement(kind, params, format);
    } catch (caught) {
      toast.error(t.exportError(errorText(caught)));
    }
  };
  return (
    <Can permission={FINANCE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<FileBarChart className="h-8 w-8" />}
          title={title}
          description={intro}
          actions={(['csv', 'xls', 'pdf'] as const).map((format) => (
            <Button key={format} variant="secondary" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => void exportAs(format)}>
              {t[format]}
            </Button>
          ))}
        />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">{filters}</div>
          <div className="p-2">{children}</div>
        </Card>
      </div>
    </Can>
  );
}

const BranchField = ({ choice }: { choice: ReturnType<typeof useBranchChoice> }) => (
  <Field label={t.branch}>
    <SearchSelect className="w-64" aria-label={t.branch} value={choice.branchId} onChange={choice.setBranchId} options={choice.options} />
  </Field>
);
const DateField = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <Field label={label}>
    <input type="date" className="field-input w-44" value={value} onChange={(event) => event.target.value && onChange(event.target.value)} />
  </Field>
);
const Status = ({ ok, good, bad }: { ok: boolean; good: string; bad: string }) => (
  <p role="status" className={`m-2 rounded-lg px-4 py-2 text-sm ${ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{ok ? good : bad}</p>
);
const Cell = ({ value, strong }: { value: string; strong?: boolean }) => <td className={`px-3 py-2 text-right font-mono ${strong ? 'font-semibold' : ''} ${Number(value) < 0 ? 'text-red-700' : ''}`}>{money(value)}</td>;

/** Accounting › Trial balance (CMSR-73). */
export function TrialBalancePage() {
  const choice = useBranchChoice();
  const [asOf, setAsOf] = useState(() => toKigaliIsoDate(new Date()));
  const params = { asOf, branchId: choice.branchId || undefined };
  const report = useTrialBalance(params);
  const r = t.tb;
  const data = report.data;
  return (
    <StatementFrame kind="trial-balance" title={r.title} intro={r.intro} params={params} filters={<><BranchField choice={choice} /><DateField label={t.asOf} value={asOf} onChange={setAsOf} /></>}>
      {report.isLoading && <LoadingState />}
      {report.isError && <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />}
      {data && data.rows.length === 0 && <EmptyState message={r.empty} />}
      {data && data.rows.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                  <th className="rounded-l-lg px-3 py-3">{r.code}</th>
                  <th className="px-3 py-3">{r.account}</th>
                  <th className="px-3 py-3 text-right">{r.opening}</th>
                  <th className="px-3 py-3 text-right">{r.debit}</th>
                  <th className="px-3 py-3 text-right">{r.credit}</th>
                  <th className="rounded-r-lg px-3 py-3 text-right">{r.closing}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.accountId} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2 font-mono text-xs font-semibold text-brand-700">{row.code}</td>
                    <td className="px-3 py-2">{row.name}</td>
                    <Cell value={row.opening} />
                    <Cell value={row.debit} />
                    <Cell value={row.credit} />
                    <Cell value={row.closing} />
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold">
                  <td className="rounded-l-lg px-3 py-3" colSpan={2}>{r.total}</td>
                  <Cell value={data.totals.opening} strong />
                  <Cell value={data.totals.debit} strong />
                  <Cell value={data.totals.credit} strong />
                  <Cell value={data.totals.closing} strong />
                </tr>
              </tbody>
            </table>
          </div>
          <Status ok={data.balanced} good={r.balanced} bad={r.notBalanced} />
        </>
      )}
    </StatementFrame>
  );
}

function PlSection({ title, rows, total, compareTotal, compare }: { title: string; rows: PlRowDto[]; total: string; compareTotal?: string; compare: boolean }) {
  const top = rows.filter((row) => !row.parentCode || !rows.some((other) => other.code === row.parentCode));
  const kids = (code: string) => rows.filter((row) => row.parentCode === code);
  const line = (row: PlRowDto, nested: boolean) => (
    <tr key={row.accountId} className="border-b border-slate-50">
      <td className={`px-3 py-2 ${nested ? 'pl-8 text-slate-600' : ''}`}><span className="mr-2 font-mono text-xs text-slate-500">{row.code}</span>{row.name}</td>
      <Cell value={row.amount} />
      {compare && <Cell value={row.compare ?? '0'} />}
    </tr>
  );
  return (
    <>
      <tr className="bg-slate-50 text-xs font-semibold uppercase text-slate-600"><td className="px-3 py-2" colSpan={compare ? 3 : 2}>{title}</td></tr>
      {top.flatMap((row) => [line(row, false), ...kids(row.code).map((kid) => line(kid, true))])}
      <tr className="font-semibold"><td className="px-3 py-2">{en.accounting.statements.pl.total(title)}</td><Cell value={total} strong />{compare && <Cell value={compareTotal ?? '0'} strong />}</tr>
    </>
  );
}

/** Accounting › Profit and loss (CMSR-73), with an optional comparison column. */
export function ProfitLossPage() {
  const choice = useBranchChoice();
  const today = toKigaliIsoDate(new Date());
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [compare, setCompare] = useState('');
  const params = { from, to, branchId: choice.branchId || undefined, compare: compare || undefined };
  const report = useProfitLoss(params);
  const r = t.pl;
  const data = report.data;
  const c = data?.totals.compare ?? null;
  const has = Boolean(data && (data.income.length || data.costOfSales.length || data.expenses.length));
  return (
    <StatementFrame
      kind="profit-loss"
      title={r.title}
      intro={r.intro}
      params={params}
      filters={
        <>
          <BranchField choice={choice} />
          <DateField label={t.from} value={from} onChange={setFrom} />
          <DateField label={t.to} value={to} onChange={setTo} />
          <Field label={t.compare}>
            <SearchSelect className="w-52" aria-label={t.compare} value={compare} onChange={setCompare} options={[{ value: '', label: t.noCompare }, { value: 'previousPeriod', label: t.previousPeriod }, { value: 'previousYear', label: t.previousYear }]} />
          </Field>
        </>
      }
    >
      {report.isLoading && <LoadingState />}
      {report.isError && <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />}
      {data && !has && <EmptyState message={r.empty} />}
      {data && has && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="text-xs font-semibold text-slate-700">
                <th className="px-3 py-2" />
                <th className="px-3 py-2 text-right">{day(`${data.from}T00:00:00+02:00`)} – {day(`${data.to}T00:00:00+02:00`)}</th>
                {c && data.compareFrom && data.compareTo && <th className="px-3 py-2 text-right">{day(`${data.compareFrom}T00:00:00+02:00`)} – {day(`${data.compareTo}T00:00:00+02:00`)}</th>}
              </tr>
            </thead>
            <tbody>
              <PlSection title={r.income} rows={data.income} total={data.totals.income} compareTotal={c?.income} compare={Boolean(c)} />
              <PlSection title={r.costOfSales} rows={data.costOfSales} total={data.totals.costOfSales} compareTotal={c?.costOfSales} compare={Boolean(c)} />
              <tr className="bg-brand-50 font-semibold"><td className="px-3 py-2">{r.grossProfit}</td><Cell value={data.totals.grossProfit} strong />{c && <Cell value={c.grossProfit} strong />}</tr>
              <PlSection title={r.expenses} rows={data.expenses} total={data.totals.expenses} compareTotal={c?.expenses} compare={Boolean(c)} />
              <tr className="bg-slate-100 text-base font-semibold"><td className="px-3 py-3">{r.netProfit}</td><Cell value={data.totals.netProfit} strong />{c && <Cell value={c.netProfit} strong />}</tr>
            </tbody>
          </table>
        </div>
      )}
    </StatementFrame>
  );
}

/** Accounting › Balance sheet (CMSR-73). */
export function BalanceSheetPage() {
  const choice = useBranchChoice();
  const [asOf, setAsOf] = useState(() => toKigaliIsoDate(new Date()));
  const params = { asOf, branchId: choice.branchId || undefined };
  const report = useBalanceSheet(params);
  const r = t.bs;
  const data = report.data;
  const section = (title: string, rows: { accountId: string | null; code: string | null; name: string; amount: string }[], total: string) => (
    <>
      <tr className="bg-slate-50 text-xs font-semibold uppercase text-slate-600"><td className="px-3 py-2" colSpan={2}>{title}</td></tr>
      {rows.map((row) => (
        <tr key={row.accountId ?? row.name} className="border-b border-slate-50">
          <td className="px-3 py-2"><span className="mr-2 font-mono text-xs text-slate-500">{row.code}</span>{row.name}</td>
          <Cell value={row.amount} />
        </tr>
      ))}
      <tr className="font-semibold"><td className="px-3 py-2">{r.total(title)}</td><Cell value={total} strong /></tr>
    </>
  );
  return (
    <StatementFrame kind="balance-sheet" title={r.title} intro={r.intro} params={params} filters={<><BranchField choice={choice} /><DateField label={t.asOf} value={asOf} onChange={setAsOf} /></>}>
      {report.isLoading && <LoadingState />}
      {report.isError && <ErrorState message={report.error.message} onRetry={() => void report.refetch()} />}
      {data && data.assets.length === 0 && data.liabilities.length === 0 && <EmptyState message={r.empty} />}
      {data && (data.assets.length > 0 || data.liabilities.length > 0) && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <tbody>
                {section(r.assets, data.assets, data.totals.assets)}
                {section(r.liabilities, data.liabilities, data.totals.liabilities)}
                {section(r.equity, data.equity, data.totals.equity)}
                <tr className="bg-slate-100 font-semibold"><td className="px-3 py-3">{r.liabilitiesAndEquity}</td><Cell value={data.totals.liabilitiesAndEquity} strong /></tr>
              </tbody>
            </table>
          </div>
          <Status ok={data.balanced} good={r.balanced} bad={r.notBalanced} />
        </>
      )}
    </StatementFrame>
  );
}

/** Accounting › Month-end close (CMSR-73): close a finished month for good. */
export function PeriodsPage() {
  const canClose = usePermission(FINANCE_WRITE_PERMISSIONS);
  const periods = usePeriods();
  const close = useClosePeriod();
  const confirm = useConfirm();
  const toast = useToast();
  const r = t.periods;
  const run = async (period: string) => {
    if (!(await confirm({ title: r.confirmTitle(period), message: r.confirm(period), confirmLabel: r.close }))) return;
    try {
      await close.mutateAsync(period);
      toast.success(r.done(period));
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  return (
    <Can permission={FINANCE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Lock className="h-8 w-8" />} title={r.title} description={r.intro} />
        <Card className="p-2">
          {periods.isLoading && <LoadingState />}
          {periods.isError && <ErrorState message={periods.error.message} onRetry={() => void periods.refetch()} />}
          {periods.data?.length === 0 && <EmptyState message={r.empty} />}
          {periods.data && periods.data.length > 0 && (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                  <th className="rounded-l-lg px-4 py-3">{r.period}</th>
                  <th className="px-3 py-3">{r.status}</th>
                  <th className="px-3 py-3 text-right">{r.entries}</th>
                  <th className="px-3 py-3">{r.closedBy}</th>
                  <th className="rounded-r-lg px-3 py-3" />
                </tr>
              </thead>
              <tbody>
                {periods.data.map((period) => (
                  <tr key={period.period} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3 font-mono font-semibold">{period.period}</td>
                    <td className="px-3 py-3"><Badge tone={period.status === 'CLOSED' ? 'slate' : 'green'}>{period.status === 'CLOSED' ? r.closed : r.open}</Badge></td>
                    <td className="px-3 py-3 text-right font-mono">{period.entryCount}</td>
                    <td className="px-3 py-3 text-slate-600">{period.closedBy ? `${period.closedBy} · ${day(period.closedAt!)}` : ''}</td>
                    <td className="px-3 py-3 text-right">
                      {canClose && period.status === 'OPEN' && (
                        <RowMenu label={en.common.actions} items={[{ label: r.close, icon: <Lock className="h-4 w-4" />, danger: true, disabled: !period.closable || close.isPending, hint: period.closable ? undefined : r.notEnded, onSelect: () => void run(period.period) }]} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </Can>
  );
}
