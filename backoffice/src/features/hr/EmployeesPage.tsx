import { Plus, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiClientError, HR_READ_PERMISSIONS, HR_WRITE_PERMISSIONS, employeeSchema, toKigaliIsoDate, type EmployeeDetailDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { session } from '../../lib/api.js';
import { useUserOptions, useUsers } from '../users/api.js';
import { useDepartments, useEmployees, useSaveEmployee } from './api.js';

const t = en.hr.employees;
const f = en.hr.form;
const PAGE_SIZE = 25;
export const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);

export const StatusPill = ({ active }: { active: boolean }) => (
  <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{active ? t.active : t.inactive}</span>
);

/** HR › Employees (CMSR-74). */
export function EmployeesPage() {
  const canWrite = usePermission(HR_WRITE_PERMISSIONS);
  const departments = useDepartments();
  const [q, setQ] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [active, setActive] = useState('true');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(0);
  const employees = useEmployees({ q, departmentId, active, page, pageSize: PAGE_SIZE });
  const data = employees.data;
  const last = data ? Math.min(page * PAGE_SIZE, data.total) : 0;

  return (
    <Can permission={HR_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Users className="h-8 w-8" />} title={t.title} description={t.intro} actions={canWrite && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding((n) => n + 1)}>{t.add}</Button>} />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
            <input className="field-input w-64" aria-label={t.search} placeholder={t.search} value={q} onChange={(event) => { setQ(event.target.value); setPage(1); }} />
            <SearchSelect className="w-52" aria-label={t.department} value={departmentId} onChange={(value) => { setDepartmentId(value); setPage(1); }} options={[{ value: '', label: t.allDepartments }, ...(departments.data ?? []).map((d) => ({ value: d.id, label: d.name }))]} />
            <SearchSelect className="w-48" aria-label={t.status} value={active} onChange={(value) => { setActive(value); setPage(1); }} options={[{ value: 'true', label: t.activeOnly }, { value: 'false', label: t.inactiveOnly }, { value: '', label: t.allStatuses }]} />
          </div>
          <div className="p-2">
            {employees.isLoading && <LoadingState />}
            {employees.isError && <ErrorState message={employees.error.message} onRetry={() => void employees.refetch()} />}
            {data?.data.length === 0 && <EmptyState message={t.empty} />}
            {data && data.data.length > 0 && (
              <div className="overflow-x-auto">
                <table aria-label={t.title} className="w-full min-w-[820px] text-left text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                  <thead>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.name}</th>
                      <th className="px-3 py-3">{t.position}</th>
                      <th className="px-3 py-3">{t.department}</th>
                      <th className="px-3 py-3">{t.branch}</th>
                      <th className="px-3 py-3">{t.contract}</th>
                      <th className="rounded-r-lg px-3 py-3">{t.status}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.data.map((row) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3 font-medium"><Link className="text-brand-700 hover:underline" to={`/hr/employees/${row.id}`}>{row.fullName}</Link></td>
                        <td className="px-3 py-3">{row.position}</td>
                        <td className="px-3 py-3">{row.departmentName ?? <span className="text-slate-400">—</span>}</td>
                        <td className="px-3 py-3">{row.branchName}</td>
                        <td className="px-3 py-3">{row.activeContract ? en.hr.contractTypes[row.activeContract.type] : <span className="text-slate-400">{t.noContract}</span>}</td>
                        <td className="px-3 py-3"><StatusPill active={row.active} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {data && data.total > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{en.sales.page((page - 1) * PAGE_SIZE + 1, last, data.total)}</span>
              <span className="flex gap-1.5">
                <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => setPage((v) => v - 1)}>{en.sales.previous}</Button>
                <Button variant="secondary" size="sm" disabled={last >= data.total} onClick={() => setPage((v) => v + 1)}>{en.sales.next}</Button>
              </span>
            </div>
          )}
        </Card>
        {adding > 0 && <EmployeeDrawer key={adding} onClose={() => setAdding(0)} />}
      </div>
    </Can>
  );
}

/** Add (no employee) or edit an employee. The national ID is never pre-filled: leaving it empty keeps the one on file. */
export function EmployeeDrawer({ employee, onClose }: { employee?: EmployeeDetailDto; onClose: () => void }) {
  const save = useSaveEmployee();
  const toast = useToast();
  const departments = useDepartments();
  const options = useUserOptions();
  const users = useUsers({ page: 1, pageSize: 100 });
  const branchOptions = options.data?.branches.map((b) => ({ value: b.id, label: `${b.name} · ${b.bhfId}` })) ?? [{ value: session.getBranchId() ?? '', label: employee?.branchName ?? '—' }];
  const [values, setValues] = useState({
    branchId: employee?.branchId ?? session.getBranchId() ?? '',
    departmentId: employee?.departmentId ?? '',
    userId: employee?.userId ?? '',
    fullName: employee?.fullName ?? '',
    nationalId: '',
    phone: employee?.phone ?? '',
    email: employee?.email ?? '',
    hireDate: employee?.hireDate ?? toKigaliIsoDate(new Date()),
    position: employee?.position ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) => setValues({ ...values, [key]: event.target.value });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const parsed = employeeSchema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      const saved = await save.mutateAsync({ id: employee?.id, ...parsed.data });
      toast.success(f.saved(saved.fullName));
      onClose();
    } catch (caught) {
      setServerError(errorText(caught));
    }
  };

  return (
    <Drawer open onClose={onClose} title={employee ? f.editTitle : f.addTitle}>
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <Field label={f.fullName} required error={errors.fullName}><input className="field-input" maxLength={120} value={values.fullName} onChange={set('fullName')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={f.position} required error={errors.position}><input className="field-input" maxLength={80} value={values.position} onChange={set('position')} /></Field>
            <Field label={f.hireDate} required error={errors.hireDate}><input type="date" className="field-input" value={values.hireDate} onChange={set('hireDate')} /></Field>
          </div>
          <Field label={f.nationalId} error={errors.nationalId} hint={f.nationalIdHint}><input className="field-input" autoComplete="off" maxLength={20} value={values.nationalId} onChange={set('nationalId')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={f.phone} error={errors.phone}><input className="field-input" maxLength={20} value={values.phone} onChange={set('phone')} /></Field>
            <Field label={f.email} error={errors.email}><input className="field-input" maxLength={100} value={values.email} onChange={set('email')} /></Field>
          </div>
          <Field label={f.branch} required error={errors.branchId}>
            <SearchSelect aria-label={f.branch} value={values.branchId} onChange={(branchId) => setValues({ ...values, branchId })} options={branchOptions} />
          </Field>
          <Field label={f.department} error={errors.departmentId}>
            <SearchSelect aria-label={f.department} value={values.departmentId} onChange={(departmentId) => setValues({ ...values, departmentId })} options={[{ value: '', label: t.none }, ...(departments.data ?? []).filter((d) => d.active).map((d) => ({ value: d.id, label: d.name }))]} />
          </Field>
          {users.data && (
            <Field label={f.login} hint={f.loginHint} error={errors.userId}>
              <SearchSelect aria-label={f.login} value={values.userId} onChange={(userId) => setValues({ ...values, userId })} options={[{ value: '', label: f.noLogin }, ...users.data.data.map((u) => ({ value: u.id, label: u.fullName ? `${u.fullName} (${u.username})` : u.username }))]} />
            </Field>
          )}
          {serverError && <p role="alert" className="text-sm text-red-600">{serverError}</p>}
        </div>
        <div className="drawer-footer flex justify-end gap-2 border-t border-slate-100 p-4">
          <Button variant="secondary" onClick={onClose}>{f.cancel}</Button>
          <Button type="submit" disabled={save.isPending}>{f.save}</Button>
        </div>
      </form>
    </Drawer>
  );
}
