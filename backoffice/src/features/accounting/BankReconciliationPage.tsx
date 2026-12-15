import { ArrowLeft, CheckCircle2, Landmark, Plus, Sparkles, Upload } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { ApiClientError, FINANCE_READ_PERMISSIONS, FINANCE_WRITE_PERMISSIONS, Decimal, createReconciliationSchema, toKigaliIsoDate, type ReconciliationDetailDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { useBankAccounts } from '../payments/api.js';
import { useCloseReconciliation, useCreateReconciliation, useImportStatement, useReconciliation, useReconciliations, useSaveMatches } from './api.js';
import { money } from './ChartOfAccountsPage.js';

const t = en.finance.bank;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);

/** Accounting › Bank reconciliation (CMSR-72): statement lines on one side, the books on the other, a difference to bring to zero. */
export function BankReconciliationPage() {
  const canWrite = usePermission(FINANCE_WRITE_PERMISSIONS);
  const list = useReconciliations();
  const [openId, setOpenId] = useState<string | null>(null);
  const [starting, setStarting] = useState(0);

  return (
    <Can permission={FINANCE_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      {openId ? (
        <ReconciliationView id={openId} canWrite={canWrite} onBack={() => setOpenId(null)} />
      ) : (
        <div className="space-y-6">
          <PageHeader icon={<Landmark className="h-8 w-8" />} title={t.title} description={t.intro} actions={canWrite && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setStarting((n) => n + 1)}>{t.start}</Button>} />
          <Card className="p-2">
            {list.isLoading && <LoadingState />}
            {list.isError && <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />}
            {list.data?.length === 0 && <EmptyState message={t.empty} />}
            {list.data && list.data.length > 0 && (
              <table className="w-full text-left text-sm">
                <tbody>
                  {list.data.map((rec) => (
                    <tr key={rec.id} className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50" onClick={() => setOpenId(rec.id)}>
                      <td className="px-4 py-3 font-medium">{rec.bankAccountName}<span className="block text-xs text-slate-500">{t.statementDate}: {rec.statementDate}</span></td>
                      <td className="px-3 py-3 text-right font-mono">{money(rec.statementBalance)}</td>
                      <td className="px-3 py-3 text-right text-xs text-slate-500">{rec.matchedCount}/{rec.lineCount}</td>
                      <td className="px-3 py-3 text-right font-mono">{t.difference}: {money(rec.difference)}</td>
                      <td className="px-3 py-3"><Badge tone={rec.status === 'OPEN' ? 'amber' : 'green'}>{t.status[rec.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          {starting > 0 && <StartDrawer key={starting} onClose={() => setStarting(0)} onStarted={(id) => { setStarting(0); setOpenId(id); }} />}
        </div>
      )}
    </Can>
  );
}

function StartDrawer({ onClose, onStarted }: { onClose: () => void; onStarted: (id: string) => void }) {
  const banks = useBankAccounts();
  const create = useCreateReconciliation();
  const [values, setValues] = useState({ bankAccountId: '', statementDate: toKigaliIsoDate(new Date()), statementBalance: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const parsed = createReconciliationSchema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    try {
      onStarted((await create.mutateAsync(parsed.data)).id);
    } catch (caught) {
      setServerError(errorText(caught));
    }
  };
  return (
    <Drawer open onClose={onClose} title={t.start}>
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <Field label={t.bankAccount} required error={errors.bankAccountId}>
            <SearchSelect aria-label={t.bankAccount} placeholder={en.select.placeholder} value={values.bankAccountId} onChange={(bankAccountId) => setValues({ ...values, bankAccountId })} options={(banks.data ?? []).filter((b) => b.active).map((b) => ({ value: b.id, label: b.name, description: b.bankName }))} />
          </Field>
          <Field label={t.statementDate} required error={errors.statementDate}>
            <input type="date" className="field-input" value={values.statementDate} onChange={(event) => setValues({ ...values, statementDate: event.target.value })} />
          </Field>
          <Field label={t.statementBalance} required error={errors.statementBalance}>
            <input className="field-input text-right" inputMode="decimal" value={values.statementBalance} onChange={(event) => setValues({ ...values, statementBalance: event.target.value.replace(/[^0-9.-]/g, '') })} />
          </Field>
          {serverError && <ErrorState message={serverError} />}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>{en.common.cancel}</Button>
          <Button type="submit" disabled={create.isPending}>{create.isPending ? en.common.saving : t.create}</Button>
        </div>
      </form>
    </Drawer>
  );
}

function ReconciliationView({ id, canWrite, onBack }: { id: string; canWrite: boolean; onBack: () => void }) {
  const detail = useReconciliation(id);
  const save = useSaveMatches(id);
  const importer = useImportStatement(id);
  const close = useCloseReconciliation(id);
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const rec = detail.data;
  const editable = canWrite && rec?.status === 'OPEN';

  const run = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action();
      if (done) toast.success(done);
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };
  const importFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    await run(async () => {
      const result = await importer.mutateAsync(text);
      toast.success(t.imported(result.imported, result.skipped));
    });
    if (fileInput.current) fileInput.current.value = '';
  };
  const suggestions = (rec?.statementLines ?? []).filter((line) => !line.journalLineId && line.suggestedJournalLineId);
  const ledgerById = new Map((rec?.ledgerLines ?? []).map((line) => [line.id, line]));
  const freeFor = (amount: string, own: string | null) => (rec?.ledgerLines ?? []).filter((line) => line.amount === amount && (!line.matchedStatementLineId || line.id === own));
  const zero = rec ? new Decimal(rec.difference).isZero() : false;

  return (
    <div className="space-y-6">
      <PageHeader icon={<Landmark className="h-8 w-8" />} title={rec ? `${t.title} · ${rec.bankAccountName}` : t.title} description={rec ? `${t.statementDate}: ${rec.statementDate} · ${rec.ledgerAccountCode}` : undefined} actions={<Button variant="secondary" size="sm" icon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>{t.back}</Button>} />
      {detail.isLoading && <LoadingState />}
      {detail.isError && <ErrorState message={detail.error.message} onRetry={() => void detail.refetch()} />}
      {rec && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="p-4"><span className="text-xs text-slate-500">{t.statementBalance2}</span><span className="block font-mono text-lg font-semibold">{money(rec.statementBalance)}</span></Card>
            <Card className="p-4"><span className="text-xs text-slate-500">{t.cleared}</span><span className="block font-mono text-lg font-semibold">{money(rec.clearedBalance)}</span></Card>
            <Card className={`p-4 ${zero ? 'bg-emerald-50' : 'bg-amber-50'}`}><span className="text-xs text-slate-600">{t.difference}</span><span className="block font-mono text-lg font-semibold">{money(rec.difference)}</span></Card>
          </div>
          {rec.status === 'CLOSED' ? (
            <p role="status" className="rounded-lg bg-slate-50 px-4 py-2 text-sm text-slate-600">{t.closedNote}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {editable && (
                <>
                  <input ref={fileInput} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(event) => void importFile(event.target.files?.[0] ?? null)} />
                  <Button variant="secondary" size="sm" icon={<Upload className="h-4 w-4" />} onClick={() => fileInput.current?.click()}>{t.import}</Button>
                  <Button variant="secondary" size="sm" icon={<Sparkles className="h-4 w-4" />} disabled={suggestions.length === 0 || save.isPending} onClick={() => void run(() => save.mutateAsync({ matches: suggestions.map((line) => ({ statementLineId: line.id, journalLineId: line.suggestedJournalLineId! })) }), t.suggestionsDone(suggestions.length))}>
                    {t.suggest} ({suggestions.length})
                  </Button>
                  <Button size="sm" icon={<CheckCircle2 className="h-4 w-4" />} disabled={!zero || close.isPending} onClick={() => void run(() => close.mutateAsync(undefined), t.closed)}>{t.close}</Button>
                </>
              )}
              <span className="text-xs text-slate-500">{t.importHint}</span>
            </div>
          )}
          {zero && rec.status === 'OPEN' && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{t.balanced}</p>}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">{t.statementLines}</h2>
              {rec.statementLines.length === 0 && <EmptyState message={t.noLines} />}
              <ul className="divide-y divide-slate-100">
                {rec.statementLines.map((line) => (
                  <li key={line.id} className="space-y-1.5 px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span><span className="text-slate-500">{line.date}</span> · {line.ref}</span>
                      <span className={`font-mono ${Number(line.amount) < 0 ? 'text-red-700' : ''}`}>{money(line.amount)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {line.journalLineId ? <Badge tone="green">{t.matchedWith} {ledgerById.get(line.journalLineId) ? `#${ledgerById.get(line.journalLineId)!.entryNo}` : ''}</Badge> : <Badge tone={line.suggestedJournalLineId ? 'amber' : 'slate'}>{t.unmatched}</Badge>}
                      {editable && (
                        <>
                          <SearchSelect
                            className="min-w-[12rem] flex-1"
                            aria-label={`${t.choose}: ${line.ref}`}
                            placeholder={t.choose}
                            value={line.journalLineId ?? ''}
                            onChange={(value) => void run(() => save.mutateAsync({ matches: [{ statementLineId: line.id, journalLineId: value || null }] }))}
                            options={[{ value: '', label: line.journalLineId ? t.unmatch : t.choose }, ...freeFor(line.amount, line.journalLineId).map((l) => ({ value: l.id, label: `#${l.entryNo} · ${l.date} · ${l.memo ?? ''}`.trim() }))]}
                          />
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="overflow-hidden">
              <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">{t.ledgerLines}</h2>
              {rec.ledgerLines.length === 0 && <EmptyState message={t.noLedger} />}
              <ul className="divide-y divide-slate-100">
                {rec.ledgerLines.map((line) => (
                  <li key={line.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span>
                      <span className="text-slate-500">{line.date}</span> · {t.entry} {line.entryNo}
                      {line.memo && <span className="block text-xs text-slate-500">{line.memo}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      {line.matchedStatementLineId && <Badge tone="green">{t.matchedWith}</Badge>}
                      <span className={`font-mono ${Number(line.amount) < 0 ? 'text-red-700' : ''}`}>{money(line.amount)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
          {editable && <p className="text-xs text-slate-500">{t.bookFee}</p>}
        </>
      )}
    </div>
  );
}

export type { ReconciliationDetailDto };
