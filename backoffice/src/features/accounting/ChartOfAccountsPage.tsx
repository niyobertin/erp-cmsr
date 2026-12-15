import { BookOpen, Plus, Power, PowerOff } from 'lucide-react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { useState, type FormEvent } from 'react';
import { ACCOUNTING_PERMISSIONS, ACCOUNTING_READ_PERMISSIONS, ACCOUNT_TYPES, ApiClientError, createAccountSchema, type AccountDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useAccounts, useCreateAccount, useLedger, useSetAccountActive } from './api.js';

const t = en.accounting.accounts;
const TONES = { ASSET: 'blue', LIABILITY: 'amber', EQUITY: 'purple', INCOME: 'green', EXPENSE: 'red' } as const;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
export const money = (value: string) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kigali', dateStyle: 'medium' }).format(new Date(iso));

/** Accounting › Chart of accounts (CMSR-71): the accounts with their balances; the row opens the account ledger. */
export function ChartOfAccountsPage() {
  const canWrite = usePermission(ACCOUNTING_PERMISSIONS);
  const accounts = useAccounts();
  const setActive = useSetAccountActive();
  const toast = useToast();
  const confirm = useConfirm();
  const [showInactive, setShowInactive] = useState(false);
  const [adding, setAdding] = useState(0);
  const [ledgerId, setLedgerId] = useState<string | null>(null);

  const toggle = async (account: AccountDto) => {
    if (account.active && !(await confirm({ title: `${t.deactivate} ${account.code}?`, message: account.name, confirmLabel: t.deactivate }))) return;
    try {
      await setActive.mutateAsync({ id: account.id, active: !account.active });
      toast.success(account.active ? t.deactivated(account.code) : t.activated(account.code));
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  const rows = (accounts.data ?? []).filter((account) => showInactive || account.active);
  const depth = (account: AccountDto) => (account.parentId ? 1 : 0);

  return (
    <Can permission={ACCOUNTING_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<BookOpen className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={canWrite && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding((n) => n + 1)}>{t.add}</Button>}
        />
        <Card className="overflow-hidden">
          <div className="flex justify-end border-b border-slate-100 p-4">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
              {t.showInactive}
            </label>
          </div>
          <div className="p-2">
            {accounts.isLoading && <LoadingState />}
            {accounts.isError && <ErrorState message={accounts.error.message} onRetry={() => void accounts.refetch()} />}
            {accounts.data && rows.length === 0 && <EmptyState message={t.empty} />}
            {rows.length > 0 && (
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="rounded-l-lg px-4 py-3">{t.code}</th>
                    <th className="px-4 py-3">{t.name}</th>
                    <th className="px-4 py-3">{t.type}</th>
                    <th className="px-4 py-3 text-right">{t.balance}</th>
                    <th className="rounded-r-lg px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((account) => (
                    <tr key={account.id} className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50" onClick={() => setLedgerId(account.id)}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-700">{account.code}</td>
                      <td className="px-4 py-3" style={{ paddingLeft: `${1 + depth(account) * 1.5}rem` }}>
                        <span className={account.active ? '' : 'text-slate-400 line-through'}>{account.name}</span>
                        {account.isSystem && <span className="ml-2 text-2xs text-slate-400">{t.system}</span>}
                      </td>
                      <td className="px-4 py-3"><Badge tone={TONES[account.type]}>{en.accounting.types[account.type]}</Badge></td>
                      <td className="px-4 py-3 text-right font-mono">{money(account.balance)}</td>
                      <td className="px-4 py-3 text-right" onClick={(event) => event.stopPropagation()}>
                        {canWrite && !account.isSystem && (
                          <RowMenu label={en.common.actions} items={[{ label: account.active ? t.deactivate : t.activate, icon: account.active ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />, danger: account.active, disabled: setActive.isPending, onSelect: () => void toggle(account) }]} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
        {adding > 0 && <AccountDrawer key={adding} accounts={accounts.data ?? []} onClose={() => setAdding(0)} />}
        <LedgerDrawer accountId={ledgerId} onClose={() => setLedgerId(null)} />
      </div>
    </Can>
  );
}

function AccountDrawer({ accounts, onClose }: { accounts: AccountDto[]; onClose: () => void }) {
  const create = useCreateAccount();
  const toast = useToast();
  const [values, setValues] = useState({ code: '', name: '', type: 'EXPENSE' as (typeof ACCOUNT_TYPES)[number], parentId: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const parsed = createAccountSchema.safeParse({ ...values, parentId: values.parentId || null });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      const saved = await create.mutateAsync(parsed.data);
      toast.success(t.saved(saved.code));
      onClose();
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.code === 'ACCOUNT_CODE_TAKEN') setErrors({ code: caught.message });
      else setServerError(errorText(caught));
    }
  };
  const parents = accounts.filter((account) => account.type === values.type && !account.parentId && account.active);

  return (
    <Drawer open onClose={onClose} title={t.add}>
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <Field label={t.code} required error={errors.code} hint={t.codeHint}>
            <input className="field-input font-mono" maxLength={10} autoFocus inputMode="numeric" value={values.code} onChange={(event) => setValues({ ...values, code: event.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label={t.name} required error={errors.name}>
            <input className="field-input" maxLength={120} value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} />
          </Field>
          <Field label={t.type} required>
            <SearchSelect aria-label={t.type} value={values.type} onChange={(type) => setValues({ ...values, type: type as typeof values.type, parentId: '' })} options={ACCOUNT_TYPES.map((value) => ({ value, label: en.accounting.types[value] ?? value }))} />
          </Field>
          <Field label={t.parent}>
            <SearchSelect aria-label={t.parent} value={values.parentId} onChange={(parentId) => setValues({ ...values, parentId })} options={[{ value: '', label: t.noParent }, ...parents.map((account) => ({ value: account.id, label: `${account.code} ${account.name}` }))]} />
          </Field>
          {serverError && <ErrorState message={serverError} />}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>{en.common.cancel}</Button>
          <Button type="submit" disabled={create.isPending}>{create.isPending ? en.common.saving : t.save}</Button>
        </div>
      </form>
    </Drawer>
  );
}

const L = en.accounting.ledger;
function LedgerDrawer({ accountId, onClose }: { accountId: string | null; onClose: () => void }) {
  const [range, setRange] = useState<{ from?: string; to?: string }>({});
  const ledger = useLedger(accountId, range);
  const data = ledger.data;
  return (
    <Drawer open={Boolean(accountId)} onClose={onClose} title={data ? L.title(data.account.code, data.account.name) : undefined} className="max-w-3xl">
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={L.from}>
            <input type="date" className="field-input" value={range.from ?? ''} onChange={(event) => setRange({ ...range, from: event.target.value || undefined })} />
          </Field>
          <Field label={L.to}>
            <input type="date" className="field-input" value={range.to ?? ''} onChange={(event) => setRange({ ...range, to: event.target.value || undefined })} />
          </Field>
        </div>
        {ledger.isLoading && <LoadingState />}
        {ledger.isError && <ErrorState message={ledger.error.message} />}
        {data && (
          <>
            <div className="flex justify-between rounded-lg bg-slate-50 px-4 py-2 text-sm">
              <span>{L.opening}: <span className="font-mono font-semibold">{money(data.opening)}</span></span>
              <span>{L.closing}: <span className="font-mono font-semibold">{money(data.closing)}</span></span>
            </div>
            {data.rows.length === 0 ? (
              <EmptyState message={L.empty} />
            ) : (
              <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="rounded-l-lg px-3 py-2">{L.date}</th>
                    <th className="px-3 py-2">{L.entry}</th>
                    <th className="px-3 py-2">{L.memo}</th>
                    <th className="px-3 py-2 text-right">{L.debit}</th>
                    <th className="px-3 py-2 text-right">{L.credit}</th>
                    <th className="rounded-r-lg px-3 py-2 text-right">{L.balance}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={`${row.entryId}-${row.debit}-${row.credit}`} className="border-b border-slate-100 last:border-0">
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">{day(row.date)}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{row.entryNo} · {en.accounting.sources[row.sourceType]}</td>
                      <td className="px-3 py-2 text-slate-600">{row.memo}</td>
                      <td className="px-3 py-2 text-right font-mono">{Number(row.debit) ? money(row.debit) : ''}</td>
                      <td className="px-3 py-2 text-right font-mono">{Number(row.credit) ? money(row.credit) : ''}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{money(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}
