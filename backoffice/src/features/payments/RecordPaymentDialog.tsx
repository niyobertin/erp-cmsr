import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ApiClientError, createPaymentSchema, toKigaliIsoDate, type PartyPaymentDto, type PartyType } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState, LoadingState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { Dialog } from '../../components/ui/Popover.js';
import { en } from '../../i18n/en.js';
import { usePaymentMethods } from '../sales/api.js';
import { autoAllocate, summarize } from './allocate.js';
import { recordPayment, useBankAccounts, useOpenDocuments } from './api.js';

const t = en.payments;
const money = (value: string) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Used when the till's method list cannot be read (a user who only has purchases.manage). */
const FALLBACK_METHODS = [
  { cd: '01', name: 'CASH' },
  { cd: '04', name: 'BANK CHECK' },
  { cd: '05', name: 'DEBIT&CREDIT CARD' },
  { cd: '06', name: 'MOBILE MONEY' },
  { cd: '07', name: 'OTHER' },
];

/**
 * Record a customer receipt or a supplier payment (CMSR-70): the open documents with an input to allocate
 * to each, an "oldest first" button, and the rest shown as customer credit / supplier advance.
 */
export function RecordPaymentDialog({
  partyType,
  partyId,
  onClose,
  onRecorded,
}: {
  partyType: PartyType;
  partyId: string | null;
  onClose: () => void;
  onRecorded: (payment: PartyPaymentDto) => void;
}) {
  const docs = useOpenDocuments(partyType, partyId);
  const methods = usePaymentMethods();
  const banks = useBankAccounts();
  const [amount, setAmount] = useState('');
  const [methodCd, setMethodCd] = useState('01');
  const [bankAccountId, setBankAccountId] = useState('');
  const [paidAt, setPaidAt] = useState(toKigaliIsoDate());
  const [reference, setReference] = useState('');
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // A fresh form for every party the dialog is opened for.
  useEffect(() => {
    setAmount('');
    setAllocations({});
    setError(null);
    setReference('');
  }, [partyId]);

  const documents = useMemo(() => docs.data?.documents ?? [], [docs.data]);
  const summary = useMemo(() => summarize(amount, allocations, documents), [amount, allocations, documents]);
  const methodList = methods.data?.length ? methods.data : FALLBACK_METHODS;
  const invalid = summary.overPayment || Object.keys(summary.overBalance).length > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!partyId || invalid) return;
    setError(null);
    const parsed = createPaymentSchema.safeParse({
      partyType,
      partyId,
      methodCd,
      bankAccountId: bankAccountId || undefined,
      amount,
      paidAt: paidAt || undefined,
      reference: reference || undefined,
      allocations: Object.entries(allocations)
        .filter(([, value]) => Number(value) > 0)
        .map(([documentId, value]) => ({ documentId, amount: value })),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? en.common.error);
      return;
    }
    setSaving(true);
    try {
      onRecorded(await recordPayment(parsed.data, crypto.randomUUID()));
    } catch (caught) {
      setError(caught instanceof ApiClientError || caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={partyId !== null} onClose={onClose} title={docs.data ? t.title[partyType](docs.data.partyName) : t.record} className="max-w-2xl">
      <form onSubmit={(event) => void submit(event)} className="space-y-4 p-5">
        {docs.isLoading && <LoadingState />}
        {docs.isError && <ErrorState message={docs.error.message} onRetry={() => void docs.refetch()} />}
        {docs.data && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t.amount} required>
                <input className="field-input font-mono" type="number" min="0" step="0.01" autoFocus value={amount} onChange={(event) => setAmount(event.target.value)} />
              </Field>
              <Field label={t.paidOn}>
                <input className="field-input" type="date" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} />
              </Field>
              <Field label={t.method}>
                <select className="field-input" value={methodCd} onChange={(event) => setMethodCd(event.target.value)}>
                  {methodList.map((method) => (
                    <option key={method.cd} value={method.cd}>
                      {method.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t.bank}>
                <select className="field-input" value={bankAccountId} onChange={(event) => setBankAccountId(event.target.value)}>
                  <option value="">{t.noBank}</option>
                  {banks.data?.map((bank) => (
                    <option key={bank.id} value={bank.id}>
                      {bank.name} · {bank.bankName}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={t.reference} hint={t.referenceHint}>
              <input className="field-input" maxLength={50} value={reference} onChange={(event) => setReference(event.target.value)} />
            </Field>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-800">{t.documents}</h3>
                <span className="flex gap-2">
                  <Button variant="secondary" size="sm" disabled={documents.length === 0 || !amount} onClick={() => setAllocations(autoAllocate(amount, documents))}>
                    {t.autoAllocate}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={Object.keys(allocations).length === 0} onClick={() => setAllocations({})}>
                    {t.clearAllocations}
                  </Button>
                </span>
              </div>
              {documents.length === 0 ? (
                <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{t.noDocuments[partyType]}</p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-[12px] font-semibold text-slate-700">
                      <th className="rounded-l-lg px-3 py-2">{t.document}</th>
                      <th className="px-3 py-2">{t.due}</th>
                      <th className="px-3 py-2 text-right">{t.openBalance}</th>
                      <th className="rounded-r-lg px-3 py-2 text-right">{t.allocate}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.map((doc) => (
                      <tr key={doc.documentId} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-2 font-mono text-xs font-semibold text-brand-700">{doc.reference}</td>
                        <td className="px-3 py-2">
                          {doc.dueDate ?? '—'}
                          {doc.overdue && <span className="ml-1 text-xs font-semibold text-red-600">{t.overdue}</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{money(doc.openBalance)}</td>
                        <td className="px-3 py-2 text-right">
                          <input
                            aria-label={`${t.allocate} ${doc.reference}`}
                            className="field-input w-32 text-right font-mono"
                            type="number"
                            min="0"
                            step="0.01"
                            value={allocations[doc.documentId] ?? ''}
                            onChange={(event) => setAllocations({ ...allocations, [doc.documentId]: event.target.value })}
                          />
                          {summary.overBalance[doc.documentId] && (
                            <span role="alert" className="block text-xs text-red-600">
                              {t.overBalance}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
                <dt className="text-slate-500">{t.allocated}</dt>
                <dd className="text-right font-mono">{money(summary.allocated)}</dd>
                <dt className="font-semibold text-slate-700">{t.unallocated[partyType]}</dt>
                <dd className="text-right font-mono font-semibold">{money(summary.unallocated)}</dd>
              </dl>
              {summary.overPayment && (
                <p role="alert" className="text-xs text-red-600">
                  {t.overPayment}
                </p>
              )}
              {Number(docs.data.credit) > 0 && <p className="text-xs text-slate-500">{t.creditHeld[partyType](money(docs.data.credit))}</p>}
            </div>
            {error && <ErrorState message={error} />}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose} disabled={saving}>
                {en.common.cancel}
              </Button>
              <Button type="submit" disabled={saving || invalid || !amount}>
                {saving ? t.saving : t.submit}
              </Button>
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}
