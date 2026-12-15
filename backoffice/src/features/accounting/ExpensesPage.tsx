import { Banknote, FileText, Paperclip, Plus } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { ApiClientError, EXPENSE_ATTACHMENT_MAX_BYTES, EXPENSE_ATTACHMENT_TYPES, EXPENSE_METHODS, FINANCE_READ_PERMISSIONS, FINANCE_WRITE_PERMISSIONS, createExpenseSchema, toKigaliIsoDate, type ExpenseDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useBankAccounts } from '../payments/api.js';
import { useAccounts, useCreateExpense, useExpenses, openExpenseFile, uploadExpenseFile } from './api.js';
import { day, money } from './ChartOfAccountsPage.js';
import { usePaymentMethods } from '../sales/api.js';

const t = en.finance.expenses;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
const PAGE_SIZE = 25;

/** Accounting › Expenses (CMSR-72): spend paid at once, booked to an expense account, with an optional receipt scan. */
export function ExpensesPage() {
  const canWrite = usePermission(FINANCE_WRITE_PERMISSIONS);
  const accounts = useAccounts();
  const toast = useToast();
  const [accountId, setAccountId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(0);
  const expenses = useExpenses({ accountId, from, to, page, pageSize: PAGE_SIZE });
  const expenseAccounts = (accounts.data ?? []).filter((account) => account.type === 'EXPENSE');
  const data = expenses.data;
  const last = data ? Math.min(page * PAGE_SIZE, data.total) : 0;
  const open = async (expense: ExpenseDto) => {
    try {
      await openExpenseFile(expense);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={FINANCE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader icon={<Banknote className="h-8 w-8" />} title={t.title} description={t.intro} actions={canWrite && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding((n) => n + 1)}>{t.add}</Button>} />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
            <SearchSelect className="w-64" aria-label={t.account} value={accountId} onChange={(value) => { setAccountId(value); setPage(1); }} options={[{ value: '', label: t.allAccounts }, ...expenseAccounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))]} />
            <input type="date" className="field-input w-40" aria-label={t.from} value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} />
            <input type="date" className="field-input w-40" aria-label={t.to} value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} />
          </div>
          <div className="p-2">
            {expenses.isLoading && <LoadingState />}
            {expenses.isError && <ErrorState message={expenses.error.message} onRetry={() => void expenses.refetch()} />}
            {data?.data.length === 0 && <EmptyState message={t.empty} />}
            {data && data.data.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                      <th className="rounded-l-lg px-4 py-3">{t.no}</th>
                      <th className="px-3 py-3">{t.date}</th>
                      <th className="px-3 py-3">{t.account}</th>
                      <th className="px-3 py-3">{t.description}</th>
                      <th className="px-3 py-3 text-right">{t.amount}</th>
                      <th className="rounded-r-lg px-3 py-3">{t.receipt}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.data.map((expense) => (
                      <tr key={expense.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">{expense.expenseNo}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-600">{day(expense.spentAt)}</td>
                        <td className="px-3 py-3">{expense.accountCode ? `${expense.accountCode} ${expense.accountName}` : <span className="text-slate-400">—</span>}</td>
                        <td className="px-3 py-3">
                          {expense.description}
                          {expense.payee && <span className="block text-xs text-slate-500">{expense.payee}</span>}
                        </td>
                        <td className="px-3 py-3 text-right font-mono">{money(expense.amount)}</td>
                        <td className="px-3 py-3">
                          {expense.attachment ? (
                            <button type="button" className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline" onClick={() => void open(expense)}>
                              <FileText className="h-4 w-4" /> {t.view}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">{t.noReceipt}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50 font-semibold">
                      <td className="rounded-l-lg px-4 py-3" colSpan={4}>{t.sum}</td>
                      <td className="px-3 py-3 text-right font-mono">{money(data.sum)}</td>
                      <td className="rounded-r-lg" />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {data && data.total > PAGE_SIZE && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{en.sales.page((page - 1) * PAGE_SIZE + 1, last, data.total)}</span>
              <span className="flex gap-1.5">
                <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>{en.sales.previous}</Button>
                <Button variant="secondary" size="sm" disabled={last >= data.total} onClick={() => setPage((value) => value + 1)}>{en.sales.next}</Button>
              </span>
            </div>
          )}
        </Card>
        <p className="text-xs text-slate-500">{t.vatNote}</p>
        {adding > 0 && <ExpenseDrawer key={adding} onClose={() => setAdding(0)} />}
      </div>
    </Can>
  );
}

function ExpenseDrawer({ onClose }: { onClose: () => void }) {
  const accounts = useAccounts();
  const banks = useBankAccounts();
  const methods = usePaymentMethods();
  const create = useCreateExpense();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState({ accountId: '', amount: '', methodCd: '01', bankAccountId: '', payee: '', description: '', paidAt: toKigaliIsoDate(new Date()) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const methodName = new Map((methods.data ?? []).map((method) => [method.cd, method.name]));
  const pickFile = (picked: File | null) => {
    if (picked && !(EXPENSE_ATTACHMENT_TYPES as readonly string[]).includes(picked.type)) return setErrors((e) => ({ ...e, file: t.wrongType }));
    if (picked && picked.size > EXPENSE_ATTACHMENT_MAX_BYTES) return setErrors((e) => ({ ...e, file: t.tooBig }));
    setErrors((e) => ({ ...e, file: '' }));
    setFile(picked);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const parsed = createExpenseSchema.safeParse({ ...values, bankAccountId: values.bankAccountId || null });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = await create.mutateAsync(parsed.data);
      if (file) {
        try {
          await uploadExpenseFile(saved.id, file);
          toast.success(t.attached);
        } catch (caught) {
          toast.error(errorText(caught));
        }
      }
      toast.success(t.saved(saved.expenseNo));
      onClose();
    } catch (caught) {
      setServerError(errorText(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer open onClose={onClose} title={t.add}>
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <Field label={t.account} required error={errors.accountId}>
            <SearchSelect aria-label={t.account} placeholder={t.chooseAccount} value={values.accountId} onChange={(accountId) => setValues({ ...values, accountId })} options={(accounts.data ?? []).filter((a) => a.type === 'EXPENSE' && a.active).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} />
          </Field>
          <Field label={t.description} required error={errors.description}>
            <input className="field-input" maxLength={300} value={values.description} onChange={(event) => setValues({ ...values, description: event.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t.amount} required error={errors.amount}>
              <input className="field-input text-right" inputMode="decimal" value={values.amount} onChange={(event) => setValues({ ...values, amount: event.target.value.replace(/[^0-9.]/g, '') })} />
            </Field>
            <Field label={t.date} required error={errors.paidAt}>
              <input type="date" className="field-input" value={values.paidAt} onChange={(event) => setValues({ ...values, paidAt: event.target.value })} />
            </Field>
          </div>
          <Field label={t.method} required error={errors.methodCd}>
            <SearchSelect aria-label={t.method} value={values.methodCd} onChange={(methodCd) => setValues({ ...values, methodCd })} options={EXPENSE_METHODS.map((cd) => ({ value: cd, label: methodName.get(cd) ?? cd }))} />
          </Field>
          <Field label={t.bank} hint={t.bankHint}>
            <SearchSelect aria-label={t.bank} value={values.bankAccountId} onChange={(bankAccountId) => setValues({ ...values, bankAccountId })} options={[{ value: '', label: t.none }, ...(banks.data ?? []).filter((b) => b.active).map((b) => ({ value: b.id, label: b.name }))]} />
          </Field>
          <Field label={t.payee} error={errors.payee}>
            <input className="field-input" maxLength={120} value={values.payee} onChange={(event) => setValues({ ...values, payee: event.target.value })} />
          </Field>
          <Field label={t.receipt} error={errors.file} hint={t.attachHint}>
            <span className="flex items-center gap-2">
              <input ref={fileInput} type="file" accept={EXPENSE_ATTACHMENT_TYPES.join(',')} className="hidden" onChange={(event) => pickFile(event.target.files?.[0] ?? null)} />
              <Button variant="secondary" size="sm" icon={<Paperclip className="h-4 w-4" />} onClick={() => fileInput.current?.click()}>{t.attach}</Button>
              {file && <span className="truncate text-xs text-slate-600">{file.name}</span>}
            </span>
          </Field>
          {serverError && <ErrorState message={serverError} />}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="secondary" onClick={onClose} disabled={saving}>{en.common.cancel}</Button>
          <Button type="submit" disabled={saving}>{saving ? en.common.saving : t.save}</Button>
        </div>
      </form>
    </Drawer>
  );
}
