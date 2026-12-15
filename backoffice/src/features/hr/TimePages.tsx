import { CalendarCheck, Network, Palmtree, UserCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { HR_READ_PERMISSIONS, HR_SELF_PERMISSIONS, HR_WRITE_PERMISSIONS, LEAVE_TYPES, leaveRequestSchema, toKigaliIsoDate, type LeaveRequestDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAttendance, useCheck, useDecideLeave, useDeleteDepartment, useDepartments, useEntitlements, useLeaveRequests, useMyHr, useRequestLeave, useSaveDepartment, useSaveEntitlements } from './api.js';
import { errorText } from './EmployeesPage.js';
import { BalanceTable, LeaveTable } from './LeaveParts.js';

const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—');

/** HR › Departments. */
export function DepartmentsPage() {
  const t = en.hr.departments;
  const canWrite = usePermission(HR_WRITE_PERMISSIONS);
  const departments = useDepartments();
  const save = useSaveDepartment();
  const remove = useDeleteDepartment();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const run = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action();
      toast.success(message);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) return;
    void run(() => save.mutateAsync({ name: name.trim() }), t.saved).then(() => setName(''));
  };
  return (
    <Can permission={HR_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Network className="h-8 w-8" />} title={t.title} description={t.intro} />
        <Card className="overflow-hidden">
          {canWrite && (
            <form onSubmit={add} className="flex gap-2 border-b border-slate-100 p-4">
              <input className="field-input w-64" aria-label={t.name} placeholder={t.name} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
              <Button type="submit" disabled={save.isPending}>{t.add}</Button>
            </form>
          )}
          {departments.isLoading && <LoadingState />}
          {departments.data?.length === 0 && <EmptyState message={t.empty} />}
          {departments.data && departments.data.length > 0 && (
            <table aria-label={t.title} className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead><tr className="bg-slate-50 text-xs font-semibold text-slate-700"><th className="px-4 py-3">{t.name}</th><th className="px-3 py-3 text-right">{t.people}</th><th className="px-3 py-3" /></tr></thead>
              <tbody>
                {departments.data.map((d) => (
                  <tr key={d.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3 font-medium">
                      {editing?.id === d.id ? (
                        <input className="field-input w-64" aria-label={t.name} value={editing.name} onChange={(event) => setEditing({ id: d.id, name: event.target.value })} />
                      ) : d.name}
                    </td>
                    <td className="px-3 py-3 text-right">{d.employeeCount}</td>
                    <td className="px-3 py-3 text-right">
                      {canWrite && (editing?.id === d.id ? (
                        <Button size="sm" onClick={() => void run(() => save.mutateAsync({ id: d.id, name: editing.name.trim() }), t.saved).then(() => setEditing(null))}>{en.hr.form.save}</Button>
                      ) : (
                        <RowMenu
                          label={en.common.actions}
                          items={[
                            { label: t.rename, onSelect: () => setEditing({ id: d.id, name: d.name }) },
                            { label: t.delete, danger: true, separated: true, onSelect: () => void confirm({ title: t.deleteTitle, message: d.name, confirmLabel: t.delete }).then(async (ok) => { if (ok) await run(() => remove.mutateAsync(d.id), t.deleted); }) },
                          ]}
                        />
                      ))}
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

/** HR › Attendance: the sheet for a day or a week, with check-in for people who forgot. */
export function AttendancePage() {
  const t = en.hr.attendance;
  const today = toKigaliIsoDate(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const rows = useAttendance({ from, to });
  return (
    <Can permission={HR_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<CalendarCheck className="h-8 w-8" />} title={t.title} description={t.intro} />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
            <input type="date" className="field-input w-40" aria-label={t.from} value={from} onChange={(event) => setFrom(event.target.value)} />
            <input type="date" className="field-input w-40" aria-label={t.to} value={to} onChange={(event) => setTo(event.target.value)} />
          </div>
          {rows.isLoading && <LoadingState />}
          {rows.isError && <ErrorState message={rows.error.message} />}
          {rows.data?.length === 0 && <EmptyState message={t.empty} />}
          {rows.data && rows.data.length > 0 && (
            <table aria-label={t.title} className="w-full text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead><tr className="bg-slate-50 text-xs font-semibold text-slate-700"><th className="px-4 py-3">{t.date}</th><th className="px-3 py-3">{t.employee}</th><th className="px-3 py-3">{t.in}</th><th className="px-3 py-3">{t.out}</th><th className="px-3 py-3">{t.worked}</th></tr></thead>
              <tbody>
                {rows.data.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">{row.date}</td>
                    <td className="px-3 py-3 font-medium">{row.employeeName}</td>
                    <td className="px-3 py-3">{time(row.checkIn)}</td>
                    <td className="px-3 py-3">{time(row.checkOut)}</td>
                    <td className="px-3 py-3">{row.workedMinutes === null ? '—' : t.hours(row.workedMinutes)}</td>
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

/** HR › Leave requests: the inbox with approve / reject, and the yearly entitlements. */
export function LeavePage() {
  const t = en.hr.leave;
  const canWrite = usePermission(HR_WRITE_PERMISSIONS);
  const [status, setStatus] = useState('PENDING');
  const requests = useLeaveRequests({ status });
  const decide = useDecideLeave();
  const toast = useToast();
  const confirm = useConfirm();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const act = async (row: LeaveRequestDto, decision: 'approve' | 'reject') => {
    const label = decision === 'approve' ? t.approve : t.reject;
    if (!(await confirm({ title: `${label}?`, message: `${row.employeeName} · ${en.hr.leaveTypes[row.type]} · ${row.fromDate} → ${row.toDate} (${row.days})`, confirmLabel: label, danger: decision === 'reject' }))) return;
    try {
      await decide.mutateAsync({ id: row.id, decision, note: notes[row.id]?.trim() || undefined });
      toast.success(decision === 'approve' ? t.approved : t.rejected);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  return (
    <Can permission={HR_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Palmtree className="h-8 w-8" />} title={t.title} description={t.intro} />
        <SearchSelect className="w-52" aria-label={t.status} value={status} onChange={setStatus} options={[{ value: '', label: t.all }, ...Object.entries(en.hr.leaveStatuses).map(([value, label]) => ({ value, label }))]} />
        {requests.isLoading ? <LoadingState /> : (
          <LeaveTable
            rows={requests.data ?? []}
            showEmployee
            actions={(row) => canWrite && row.status === 'PENDING' ? (
              <span className="inline-flex items-center gap-2">
                <input className="field-input w-40" aria-label={`${t.note} ${row.employeeName}`} placeholder={t.note} maxLength={300} value={notes[row.id] ?? ''} onChange={(event) => setNotes({ ...notes, [row.id]: event.target.value })} />
                <RowMenu label={en.common.actions} items={[{ label: t.approve, onSelect: () => void act(row, 'approve') }, { label: t.reject, danger: true, separated: true, onSelect: () => void act(row, 'reject') }]} />
              </span>
            ) : <span className="text-xs text-slate-500">{row.decisionNote ?? ''}</span>}
          />
        )}
        <Entitlements canWrite={canWrite} />
      </div>
    </Can>
  );
}

function Entitlements({ canWrite }: { canWrite: boolean }) {
  const t = en.hr.leave;
  const entitlements = useEntitlements();
  const save = useSaveEntitlements();
  const toast = useToast();
  const [draft, setDraft] = useState<Record<string, string>>({});
  if (!entitlements.data) return null;
  const valueOf = (type: string, days: number | null) => draft[type] ?? (days === null ? '' : String(days));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await save.mutateAsync({ entitlements: (entitlements.data ?? []).map(({ type, days }) => { const v = valueOf(type, days).trim(); return { type, days: v === '' ? null : Number(v) }; }) });
      setDraft({});
      toast.success(t.entitlementsSaved);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-slate-800">{t.entitlements}</h2>
      <p className="mt-1 text-xs text-slate-500">{t.entitlementsIntro}</p>
      <form onSubmit={(event) => void submit(event)} className="mt-4 flex flex-wrap items-end gap-4">
        {entitlements.data.map(({ type, days }) => (
          <Field key={type} label={en.hr.leaveTypes[type] ?? type} className="w-40">
            <input className="field-input text-right" inputMode="numeric" disabled={!canWrite} value={valueOf(type, days)} onChange={(event) => setDraft({ ...draft, [type]: event.target.value.replace(/\D/g, '') })} />
          </Field>
        ))}
        {canWrite && <Button type="submit" disabled={save.isPending}>{t.saveEntitlements}</Button>}
      </form>
    </Card>
  );
}

/** HR › My HR: check in and out, my balances and my leave requests. */
export function MyHrPage() {
  const t = en.hr.mine;
  const l = en.hr.leave;
  const me = useMyHr();
  const checkIn = useCheck('check-in');
  const checkOut = useCheck('check-out');
  const ask = useRequestLeave();
  const requests = useLeaveRequests({});
  const toast = useToast();
  const [values, setValues] = useState({ type: 'ANNUAL', fromDate: toKigaliIsoDate(new Date()), toDate: toKigaliIsoDate(new Date()), reason: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const data = me.data;
  const press = async (run: () => Promise<unknown>, message: string) => {
    try {
      await run();
      toast.success(message);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = leaveRequestSchema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    await press(() => ask.mutateAsync(parsed.data), l.asked);
  };
  return (
    <Can permission={HR_SELF_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<UserCheck className="h-8 w-8" />} title={t.title} description={t.intro} />
        {me.isLoading && <LoadingState />}
        {data && !data.employee && <Card className="p-6 text-sm text-slate-600">{t.notLinked}</Card>}
        {data?.employee && (
          <>
            <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <p className="text-xs font-medium text-slate-500">{t.today}</p>
                <p className="mt-1 text-sm text-slate-900">{data.today?.checkIn ? `${en.hr.attendance.in} ${time(data.today.checkIn)}${data.today.checkOut ? ` · ${en.hr.attendance.out} ${time(data.today.checkOut)}` : ''}` : t.notYet}</p>
              </div>
              <span className="flex gap-2">
                <Button disabled={Boolean(data.today?.checkIn) || checkIn.isPending} onClick={() => void press(() => checkIn.mutateAsync(undefined), en.hr.attendance.checkedIn)}>{t.checkIn}</Button>
                <Button variant="secondary" disabled={!data.today?.checkIn || Boolean(data.today.checkOut) || checkOut.isPending} onClick={() => void press(() => checkOut.mutateAsync(undefined), en.hr.attendance.checkedOut)}>{t.checkOut}</Button>
              </span>
            </Card>
            <BalanceTable balances={data.balances} />
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-slate-800">{l.ask}</h2>
              <form onSubmit={(event) => void submit(event)} className="mt-4 flex flex-wrap items-end gap-3">
                <Field label={l.type} error={errors.type} className="w-48"><SearchSelect aria-label={l.type} value={values.type} onChange={(type) => setValues({ ...values, type })} options={LEAVE_TYPES.map((type) => ({ value: type, label: en.hr.leaveTypes[type] ?? type }))} /></Field>
                <Field label={l.from} error={errors.fromDate}><input type="date" className="field-input" value={values.fromDate} onChange={(event) => setValues({ ...values, fromDate: event.target.value })} /></Field>
                <Field label={l.to} error={errors.toDate}><input type="date" className="field-input" value={values.toDate} onChange={(event) => setValues({ ...values, toDate: event.target.value })} /></Field>
                <Field label={l.reason} error={errors.reason} className="w-64"><input className="field-input" maxLength={300} value={values.reason} onChange={(event) => setValues({ ...values, reason: event.target.value })} /></Field>
                <Button type="submit" disabled={ask.isPending}>{l.submit}</Button>
              </form>
            </Card>
            <h2 className="text-sm font-semibold text-slate-800">{t.myRequests}</h2>
            <LeaveTable rows={requests.data ?? []} />
          </>
        )}
      </div>
    </Can>
  );
}
