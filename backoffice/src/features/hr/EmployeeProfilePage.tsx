import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CONTRACT_TYPES, HR_READ_PERMISSIONS, HR_WRITE_PERMISSIONS, contractSchema, toKigaliIsoDate, type EmployeeDetailDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { Button } from '../../components/ui/Button.js';
import { Card, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { money } from '../accounting/ChartOfAccountsPage.js';
import { useAddContract, useAttendance, useEmployee, useEndContract, useLeaveRequests, useSetEmployeeActive } from './api.js';
import { EmployeeDrawer, StatusPill, errorText } from './EmployeesPage.js';
import { BalanceTable, LeaveTable } from './LeaveParts.js';

const t = en.hr.profile;
const c = en.hr.contracts;
type Tab = keyof typeof t.tabs;

/** HR › Employee profile: details, contract history, attendance and leave balance. */
export function EmployeeProfilePage() {
  const { id = '' } = useParams();
  const employee = useEmployee(id);
  const canWrite = usePermission(HR_WRITE_PERMISSIONS);
  const toast = useToast();
  const confirm = useConfirm();
  const setActive = useSetEmployeeActive();
  const [tab, setTab] = useState<Tab>('details');
  const [editing, setEditing] = useState(false);
  const data = employee.data;

  const toggle = async (row: EmployeeDetailDto) => {
    if (row.active && !(await confirm({ title: t.deactivateTitle, message: t.deactivateBody, confirmLabel: t.deactivate }))) return;
    try {
      await setActive.mutateAsync({ id: row.id, active: !row.active });
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={HR_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <Link to="/hr/employees" className="text-sm text-brand-700 hover:underline">← {t.back}</Link>
        {employee.isLoading && <LoadingState />}
        {employee.isError && <ErrorState message={t.notFound} />}
        {data && (
          <>
            <PageHeader
              title={data.fullName}
              description={`${data.position} · ${data.branchName}${data.departmentName ? ` · ${data.departmentName}` : ''}`}
              actions={canWrite && (
                <span className="flex gap-2">
                  <Button variant="secondary" onClick={() => setEditing(true)}>{t.edit}</Button>
                  <Button variant={data.active ? 'danger' : 'secondary'} onClick={() => void toggle(data)}>{data.active ? t.deactivate : t.reactivate}</Button>
                </span>
              )}
            />
            <div role="tablist" className="flex gap-1 border-b border-slate-200">
              {(Object.keys(t.tabs) as Tab[]).map((key) => (
                <button key={key} role="tab" type="button" aria-selected={tab === key} onClick={() => setTab(key)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-600 hover:text-slate-900'}`}>{t.tabs[key]}</button>
              ))}
            </div>
            {tab === 'details' && <Details data={data} />}
            {tab === 'contracts' && <Contracts data={data} canWrite={canWrite} />}
            {tab === 'attendance' && <EmployeeAttendance id={data.id} />}
            {tab === 'leave' && <EmployeeLeave data={data} />}
            {editing && <EmployeeDrawer employee={data} onClose={() => setEditing(false)} />}
          </>
        )}
      </div>
    </Can>
  );
}

function Details({ data }: { data: EmployeeDetailDto }) {
  const rows: [string, React.ReactNode][] = [
    [en.hr.employees.status, <StatusPill key="s" active={data.active} />],
    [t.hiredOn, data.hireDate],
    [en.hr.form.phone, data.phone ?? '—'],
    [en.hr.form.email, data.email ?? '—'],
    [t.nationalId, data.nationalId ?? data.nationalIdMasked ?? '—'],
    [en.hr.employees.contract, data.activeContract ? `${en.hr.contractTypes[data.activeContract.type]} · ${money(data.activeContract.grossSalary)}` : en.hr.employees.noContract],
  ];
  return (
    <Card className="p-5">
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-1 text-sm text-slate-900">{value}</dd></div>
        ))}
      </dl>
    </Card>
  );
}

function Contracts({ data, canWrite }: { data: EmployeeDetailDto; canWrite: boolean }) {
  const [adding, setAdding] = useState(0);
  const end = useEndContract();
  const toast = useToast();
  const [endingId, setEndingId] = useState<string | null>(null);
  const [endDate, setEndDate] = useState(toKigaliIsoDate(new Date()));
  const confirm = useConfirm();
  const finish = async (contractId: string) => {
    if (!(await confirm({ title: `${c.endIt}?`, message: `${c.endTitle} ${endDate}`, confirmLabel: c.endIt }))) return;
    try {
      await end.mutateAsync({ employeeId: data.id, contractId, endDate });
      toast.success(c.ended);
      setEndingId(null);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  return (
    <Card className="overflow-hidden">
      {canWrite && <div className="flex justify-end border-b border-slate-100 p-3"><Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding((n) => n + 1)}>{c.add}</Button></div>}
      {data.contracts.length === 0 ? <p className="p-6 text-sm text-slate-500">{c.empty}</p> : (
        <table aria-label={c.add} className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
          <thead><tr className="bg-slate-50 text-xs font-semibold text-slate-700"><th className="px-4 py-3">{c.type}</th><th className="px-3 py-3">{c.start}</th><th className="px-3 py-3">{c.end}</th><th className="px-3 py-3 text-right">{c.salary}</th><th className="px-3 py-3" /></tr></thead>
          <tbody>
            {data.contracts.map((contract) => (
              <tr key={contract.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-3">{en.hr.contractTypes[contract.type]} {contract.active && <span className="ml-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">{c.current}</span>}</td>
                <td className="px-3 py-3">{contract.startDate}</td>
                <td className="px-3 py-3">{contract.endDate ?? c.openEnded}</td>
                <td className="px-3 py-3 text-right font-mono">{money(contract.grossSalary)}</td>
                <td className="px-3 py-3 text-right">
                  {canWrite && contract.active && (endingId === contract.id ? (
                    <span className="inline-flex items-center gap-2">
                      <input type="date" className="field-input w-40" aria-label={c.endTitle} value={endDate} onChange={(event) => setEndDate(event.target.value)} />
                      <Button size="sm" onClick={() => void finish(contract.id)}>{c.endIt}</Button>
                    </span>
                  ) : <RowMenu label={en.common.actions} items={[{ label: c.endIt, danger: true, onSelect: () => setEndingId(contract.id) }]} />)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding > 0 && <ContractDrawer key={adding} employeeId={data.id} onClose={() => setAdding(0)} />}
    </Card>
  );
}

function ContractDrawer({ employeeId, onClose }: { employeeId: string; onClose: () => void }) {
  const add = useAddContract();
  const toast = useToast();
  const [values, setValues] = useState({ type: 'PERMANENT', startDate: toKigaliIsoDate(new Date()), endDate: '', grossSalary: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const parsed = contractSchema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      await add.mutateAsync({ employeeId, ...parsed.data });
      toast.success(c.saved);
      onClose();
    } catch (caught) {
      setServerError(errorText(caught));
    }
  };
  return (
    <Drawer open onClose={onClose} title={c.add}>
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <Field label={c.type} required error={errors.type}>
            <SearchSelect aria-label={c.type} value={values.type} onChange={(type) => setValues({ ...values, type })} options={CONTRACT_TYPES.map((type) => ({ value: type, label: en.hr.contractTypes[type] ?? type }))} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={c.start} required error={errors.startDate}><input type="date" className="field-input" value={values.startDate} onChange={(event) => setValues({ ...values, startDate: event.target.value })} /></Field>
            <Field label={c.end} error={errors.endDate}><input type="date" className="field-input" value={values.endDate} onChange={(event) => setValues({ ...values, endDate: event.target.value })} /></Field>
          </div>
          <Field label={c.salary} required error={errors.grossSalary}><input className="field-input text-right" inputMode="decimal" value={values.grossSalary} onChange={(event) => setValues({ ...values, grossSalary: event.target.value.replace(/[^0-9.]/g, '') })} /></Field>
          {serverError && <p role="alert" className="text-sm text-red-600">{serverError}</p>}
        </div>
        <div className="drawer-footer flex justify-end gap-2 border-t border-slate-100 p-4">
          <Button variant="secondary" onClick={onClose}>{en.hr.form.cancel}</Button>
          <Button type="submit" disabled={add.isPending}>{en.hr.form.save}</Button>
        </div>
      </form>
    </Drawer>
  );
}

function EmployeeAttendance({ id }: { id: string }) {
  const to = toKigaliIsoDate(new Date());
  const from = toKigaliIsoDate(new Date(Date.now() - 30 * 86_400_000));
  const rows = useAttendance({ employeeId: id, from, to });
  const a = en.hr.attendance;
  return (
    <Card className="overflow-hidden">
      {rows.isLoading && <LoadingState />}
      {rows.data?.length === 0 && <p className="p-6 text-sm text-slate-500">{a.empty}</p>}
      {rows.data && rows.data.length > 0 && (
        <table aria-label={a.title} className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
          <thead><tr className="bg-slate-50 text-xs font-semibold text-slate-700"><th className="px-4 py-3">{a.date}</th><th className="px-3 py-3">{a.in}</th><th className="px-3 py-3">{a.out}</th><th className="px-3 py-3">{a.worked}</th></tr></thead>
          <tbody>
            {rows.data.map((row) => (
              <tr key={row.id} className="border-b border-slate-100 last:border-0">
                <td className="px-4 py-3">{row.date}</td>
                <td className="px-3 py-3">{row.checkIn ? new Date(row.checkIn).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                <td className="px-3 py-3">{row.checkOut ? new Date(row.checkOut).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                <td className="px-3 py-3">{row.workedMinutes === null ? '—' : a.hours(row.workedMinutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function EmployeeLeave({ data }: { data: EmployeeDetailDto }) {
  const requests = useLeaveRequests({ employeeId: data.id });
  return (
    <div className="space-y-4">
      <BalanceTable balances={data.leaveBalances} />
      <LeaveTable rows={requests.data ?? []} />
    </div>
  );
}
