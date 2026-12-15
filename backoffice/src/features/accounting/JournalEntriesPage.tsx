import { ChevronLeft, ChevronRight, ClipboardList, Plus, Trash2, Undo2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ACCOUNTING_PERMISSIONS, ACCOUNTING_READ_PERMISSIONS, ApiClientError, Decimal, JOURNAL_SOURCES, manualEntrySchema, type GlEntryDto } from '@cmsr/shared';
import { Can, usePermission } from '@cmsr/shared/react';
import { Button } from '../../components/ui/Button.js';
import { Badge, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/ui/Card.js';
import { Drawer } from '../../components/ui/Drawer.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { useConfirm, useToast } from '../../components/ui/feedback.js';
import { en } from '../../i18n/en.js';
import { toKigaliIsoDate } from '@cmsr/shared';
import { useAccounts, useCreateEntry, useEntries, useReverseEntry } from './api.js';
import { day, money } from './ChartOfAccountsPage.js';

const t = en.accounting.journal;
const F = en.accounting.entryForm;
const PAGE_SIZE = 20;
const TONES = { SALE: 'green', REFUND: 'red', PURCHASE: 'blue', IMPORT: 'teal', STOCK: 'amber', CASH: 'slate', PAYMENT: 'purple', PAYROLL: 'purple', EXPENSE: 'amber', MANUAL: 'slate' } as const;
const errorText = (caught: unknown) => (caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);

/** Accounting › Journal entries (CMSR-71): every posting, newest first; manual entries and reversals. */
export function JournalEntriesPage() {
  const canWrite = usePermission(ACCOUNTING_PERMISSIONS);
  const accounts = useAccounts();
  const reverse = useReverseEntry();
  const confirm = useConfirm();
  const toast = useToast();
  const [sourceType, setSourceType] = useState('');
  const [accountId, setAccountId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(0);
  const entries = useEntries({ sourceType, accountId, from, to, page, pageSize: PAGE_SIZE });
  const total = entries.data?.total ?? 0;
  const first = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(page * PAGE_SIZE, total);
  const filter = (apply: () => void) => () => {
    apply();
    setPage(1);
  };

  const undo = async (entry: GlEntryDto) => {
    if (!(await confirm({ title: t.reverseConfirmTitle, message: t.reverseConfirm(entry.entryNo), confirmLabel: t.reverse, danger: false }))) return;
    try {
      const made = await reverse.mutateAsync(entry.id);
      toast.success(t.reverseDone(made.entryNo));
    } catch (caught) {
      toast.error(errorText(caught));
    }
  };

  return (
    <Can permission={ACCOUNTING_READ_PERMISSIONS} fallback={<ErrorState message={en.common.forbidden} />}>
      <div className="space-y-6">
        <PageHeader
          icon={<ClipboardList className="h-8 w-8" />}
          title={t.title}
          description={t.intro}
          actions={canWrite && <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding((n) => n + 1)}>{t.new}</Button>}
        />
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4">
            <SearchSelect className="w-44" aria-label={t.all} value={sourceType} onChange={(value) => filter(() => setSourceType(value))()} options={[{ value: '', label: t.all }, ...JOURNAL_SOURCES.map((value) => ({ value, label: en.accounting.sources[value] ?? value }))]} />
            <SearchSelect
              className="w-64"
              aria-label={t.anyAccount}
              value={accountId}
              onChange={(value) => filter(() => setAccountId(value))()}
              options={[{ value: '', label: t.anyAccount }, ...(accounts.data ?? []).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))]}
            />
            <input type="date" className="field-input w-40" aria-label={en.accounting.ledger.from} value={from} onChange={(event) => filter(() => setFrom(event.target.value))()} />
            <input type="date" className="field-input w-40" aria-label={en.accounting.ledger.to} value={to} onChange={(event) => filter(() => setTo(event.target.value))()} />
          </div>
          <div className="space-y-3 p-4">
            {entries.isLoading && <LoadingState />}
            {entries.isError && <ErrorState message={entries.error.message} onRetry={() => void entries.refetch()} />}
            {entries.data?.data.length === 0 && <EmptyState message={t.empty} />}
            {entries.data?.data.map((entry) => (
              <EntryCard key={entry.id} entry={entry} canWrite={canWrite} onReverse={() => void undo(entry)} entryNumberOf={(id) => entries.data?.data.find((e) => e.id === id)?.entryNo} />
            ))}
          </div>
          {total > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
              <span>{en.sales.page(first, last, total)}</span>
              <span className="flex gap-1.5">
                <Button variant="secondary" size="sm" aria-label={en.sales.previous} disabled={page === 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                <Button variant="secondary" size="sm" aria-label={en.sales.next} disabled={last >= total} onClick={() => setPage((value) => value + 1)}><ChevronRight className="h-4 w-4" /></Button>
              </span>
            </div>
          )}
        </Card>
        {adding > 0 && <EntryDrawer key={adding} onClose={() => setAdding(0)} />}
      </div>
    </Can>
  );
}

function EntryCard({ entry, canWrite, onReverse, entryNumberOf }: { entry: GlEntryDto; canWrite: boolean; onReverse: () => void; entryNumberOf: (id: string) => number | undefined }) {
  const reversalNo = entry.reversedById ? entryNumberOf(entry.reversedById) : undefined;
  return (
    <div className="rounded-xl border border-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-sm">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-brand-700">{t.entryNo(entry.entryNo)}</span>
          <Badge tone={TONES[entry.sourceType]}>{en.accounting.sources[entry.sourceType]}</Badge>
          <span className="text-slate-600">{day(entry.date)}</span>
          {entry.memo && <span className="text-slate-800">{entry.memo}</span>}
          {entry.reversesId && <span className="text-xs text-amber-700">{t.reversal(entryNumberOf(entry.reversesId) ?? 0)}</span>}
          {entry.reversedById && <span className="text-xs text-slate-500">{reversalNo ? t.reversed(reversalNo) : en.accounting.journal.reverse}</span>}
        </span>
        {canWrite && !entry.reversesId && !entry.reversedById && (
          <Button variant="secondary" size="sm" icon={<Undo2 className="h-4 w-4" />} onClick={onReverse}>{t.reverse}</Button>
        )}
      </div>
      <table className="w-full text-left text-sm">
        <tbody>
          {entry.lines.map((line) => (
            <tr key={line.id} className="border-b border-slate-50 last:border-0">
              <td className="w-20 px-4 py-1.5 font-mono text-xs text-slate-500">{line.accountCode}</td>
              <td className={`px-2 py-1.5 ${Number(line.credit) ? 'pl-8 text-slate-600' : ''}`}>{line.accountName}</td>
              <td className="w-32 px-4 py-1.5 text-right font-mono">{Number(line.debit) ? money(line.debit) : ''}</td>
              <td className="w-32 px-4 py-1.5 text-right font-mono">{Number(line.credit) ? money(line.credit) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Line = { accountId: string; debit: string; credit: string };
const blank = (): Line => ({ accountId: '', debit: '', credit: '' });

function EntryDrawer({ onClose }: { onClose: () => void }) {
  const accounts = useAccounts();
  const create = useCreateEntry();
  const toast = useToast();
  const [date, setDate] = useState(() => toKigaliIsoDate(new Date()));
  const [memo, setMemo] = useState('');
  const [lines, setLines] = useState<Line[]>([blank(), blank()]);
  const [error, setError] = useState<string | null>(null);
  const sum = (key: 'debit' | 'credit') => lines.reduce((total, line) => total.plus(line[key] || 0), new Decimal(0));
  const debit = sum('debit');
  const credit = sum('credit');
  const balanced = debit.equals(credit) && debit.greaterThan(0);
  const options = (accounts.data ?? []).filter((account) => account.active).map((account) => ({ value: account.id, label: `${account.code} ${account.name}` }));
  const change = (index: number, patch: Partial<Line>) => setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const amount = (value: string) => value.replace(/[^0-9.]/g, '');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = manualEntrySchema.safeParse({
      date,
      memo,
      lines: lines.filter((line) => line.accountId || line.debit || line.credit).map((line) => ({ accountId: line.accountId, debit: line.debit || 0, credit: line.credit || 0 })),
    });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? en.common.error);
    try {
      const made = await create.mutateAsync(parsed.data);
      toast.success(F.posted(made.entryNo));
      onClose();
    } catch (caught) {
      setError(errorText(caught));
    }
  };

  return (
    <Drawer open onClose={onClose} title={F.title} className="max-w-2xl">
      <form onSubmit={(event) => void submit(event)} className="flex min-h-full flex-col">
        <div className="flex-1 space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={F.date} required>
              <input type="date" className="field-input" value={date} onChange={(event) => setDate(event.target.value)} />
            </Field>
            <Field label={F.memo} required hint={F.memoHint} className="sm:col-span-2">
              <input className="field-input" maxLength={300} value={memo} onChange={(event) => setMemo(event.target.value)} />
            </Field>
          </div>
          <div className="space-y-2">
            {lines.map((line, index) => (
              <div key={index} className="grid grid-cols-[1fr_7rem_7rem_2rem] items-center gap-2">
                <SearchSelect aria-label={F.account} placeholder={F.choose} value={line.accountId} onChange={(accountId) => change(index, { accountId })} options={options} />
                <input className="field-input text-right" inputMode="decimal" aria-label={F.debit} placeholder={F.debit} value={line.debit} onChange={(event) => change(index, { debit: amount(event.target.value), credit: event.target.value ? '' : line.credit })} />
                <input className="field-input text-right" inputMode="decimal" aria-label={F.credit} placeholder={F.credit} value={line.credit} onChange={(event) => change(index, { credit: amount(event.target.value), debit: event.target.value ? '' : line.debit })} />
                <button type="button" className="text-slate-400 hover:text-red-600 disabled:opacity-30" aria-label={F.removeLine} disabled={lines.length <= 2} onClick={() => setLines((current) => current.filter((_, i) => i !== index))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setLines((current) => [...current, blank()])}>{F.addLine}</Button>
          </div>
          <div className={`flex items-center justify-between rounded-lg px-4 py-2 text-sm ${balanced ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`} role="status">
            <span>{F.totals}</span>
            <span className="font-mono">{money(debit.toFixed(2))} / {money(credit.toFixed(2))}</span>
            <span className="font-medium">{balanced ? F.balanced : F.difference(money(debit.minus(credit).abs().toFixed(2)))}</span>
          </div>
          {error && <ErrorState message={error} />}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 p-4">
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>{en.common.cancel}</Button>
          <Button type="submit" disabled={create.isPending || !balanced}>{create.isPending ? en.common.saving : F.post}</Button>
        </div>
      </form>
    </Drawer>
  );
}
