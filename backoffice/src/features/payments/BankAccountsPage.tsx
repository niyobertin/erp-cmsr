import { Landmark, Pencil, Plus, Power, PowerOff } from 'lucide-react';
import { RowMenu } from '../../components/ui/RowMenu.js';
import { useState, type FormEvent } from 'react';
import { ApiClientError, BANK_ACCOUNT_READ_PERMISSIONS, BANK_ACCOUNT_WRITE_PERMISSIONS, bankAccountSchema, type BankAccountDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useBankAccounts, useCreateBankAccount, useSetBankAccountActive, useUpdateBankAccount } from './api.js';

const t = en.payments.bankAccounts;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);

/** Settings › Bank accounts (CMSR-70): where payments are received into or paid from. */
export function BankAccountsPage() {
  const canWrite = usePermission(BANK_ACCOUNT_WRITE_PERMISSIONS);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<{ account: BankAccountDto | null; seq: number } | null>(null);
  const accounts = useBankAccounts(showInactive);
  const setActive = useSetBankAccountActive();
  const toast = useToast();
  const confirm = useConfirm();

  const toggle = async (account: BankAccountDto) => {
    if (account.active && !(await confirm({ title: `${t.deactivate} ${account.name}?`, message: account.bankName, confirmLabel: t.deactivate }))) return;
    try {
      const saved = await setActive.mutateAsync({ id: account.id, active: !account.active });
      toast.success(saved.active ? t.activated(saved.name) : t.deactivated(saved.name));
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={BANK_ACCOUNT_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<Landmark className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={canWrite && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ account: null, seq: (editing?.seq ?? 0) + 1 })}>{t.add}</Button>}
        />
        {!canWrite && <p className="text-sm text-slate-500">{en.common.readOnly}</p>}
        <Card className="overflow-hidden">
          <div className="flex justify-end border-b border-slate-100 p-4">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
              {t.showInactive}
            </label>
          </div>
          <div className="p-3">
            {accounts.isLoading && <LoadingState />}
            {accounts.isError && <ErrorState message={accounts.error.message} onRetry={() => void accounts.refetch()} />}
            {accounts.data?.length === 0 && <EmptyState message={t.empty} />}
            {accounts.data && accounts.data.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {accounts.data.map((account) => (
                  <li key={account.id} className="flex items-center justify-between gap-3 py-3">
                    <span>
                      <span className="block font-medium text-slate-900">{account.name}</span>
                      <span className="block text-xs text-slate-500">
                        {account.bankName} · {t.accountId}: <span className="font-mono">{account.accountId}</span>
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge tone={account.active ? 'green' : 'slate'}>{account.active ? en.common.active : en.common.inactive}</Badge>
                      {canWrite && (
                        <RowMenu
                          label={en.common.actions}
                          items={[
                            { label: t.edit, icon: <Pencil className="h-4 w-4" />, onSelect: () => setEditing({ account, seq: (editing?.seq ?? 0) + 1 }) },
                            { label: account.active ? t.deactivate : t.activate, icon: account.active ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />, danger: account.active, separated: true, disabled: setActive.isPending, onSelect: () => void toggle(account) },
                          ]}
                        />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
        {editing && <BankAccountDrawer key={editing.seq} account={editing.account} onClose={() => setEditing(null)} />}
      </div>
    </Can>
  );
}

function BankAccountDrawer({ account, onClose }: { account: BankAccountDto | null; onClose: () => void }) {
  const create = useCreateBankAccount();
  const update = useUpdateBankAccount();
  const toast = useToast();
  const [values, setValues] = useState({ name: account?.name ?? '', bankName: account?.bankName ?? '', accountId: account?.accountId ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const pending = create.isPending || update.isPending;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const parsed = bankAccountSchema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      const saved = account ? await update.mutateAsync({ id: account.id, ...parsed.data }) : await create.mutateAsync(parsed.data);
      toast.success(t.saved(saved.name));
      onClose();
    } catch (caught) {
      if (caught instanceof ApiClientError && caught.code === 'BANK_ACCOUNT_NAME_TAKEN') setErrors({ name: caught.message });
      else setServerError(errorText(caught));
    }
  };

  return (
    <Drawer open onClose={onClose} title={account ? t.editTitle : t.add}>
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <Field label={t.name} required error={errors.name} hint={t.nameHint}>
            <input className="field-input" maxLength={80} autoFocus value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} />
          </Field>
          <Field label={t.bankName} required error={errors.bankName}>
            <input className="field-input" maxLength={80} value={values.bankName} onChange={(event) => setValues({ ...values, bankName: event.target.value })} />
          </Field>
          <Field label={t.accountId} required error={errors.accountId} hint={t.accountIdHint}>
            <input className="field-input font-mono" maxLength={40} value={values.accountId} onChange={(event) => setValues({ ...values, accountId: event.target.value })} />
          </Field>
          {serverError && <ErrorState message={serverError} />}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {en.common.cancel}
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? en.common.saving : t.save}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
