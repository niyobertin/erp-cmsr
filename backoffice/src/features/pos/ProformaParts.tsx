import { Check, ChevronDown, Download, FilePlus2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiClientError, addDaysIso, toKigaliIsoDate, type CreatedProformaDto } from '@cmsr/shared';
import clsx from 'clsx';
import { en } from '../../i18n/en.js';
import { downloadFile } from '../../lib/download.js';
import { formatAmount } from './format.js';
import { ReceiptPreview } from '@cmsr/shared/react';

const t = en.sales.proformaPos;

/** Asks for the validity date of the quotation (default: 14 days) and issues the proforma. */
export function ProformaDialog({
  total,
  issuing,
  error,
  hasCustomer,
  onIssue,
  onClose,
}: {
  total: string;
  issuing: boolean;
  error: unknown;
  hasCustomer: boolean;
  onIssue: (validUntil: string) => void;
  onClose: () => void;
}) {
  const today = toKigaliIsoDate();
  const [validUntil, setValidUntil] = useState(addDaysIso(today, 14));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onIssue(validUntil);
  };
  const message = error instanceof ApiClientError || error instanceof Error ? error.message : error ? en.common.error : null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" onMouseDown={onClose}>
      <form role="dialog" aria-modal="true" aria-label={t.dialogTitle} onSubmit={submit} onMouseDown={(event) => event.stopPropagation()} className="grid w-full max-w-md gap-4 rounded-2xl bg-white p-6 shadow-pop">
        <h2 className="text-xl font-bold text-slate-900">{t.dialogTitle}</h2>
        <p className="text-sm text-slate-600">
          {t.quoteTotal}: <strong className="font-mono text-slate-900">RWF {total}</strong>
        </p>
        <label className="block text-sm font-semibold text-slate-800">
          {t.validUntil}
          <input type="date" className="field-input mt-1" value={validUntil} min={addDaysIso(today, 1)} onChange={(event) => setValidUntil(event.target.value)} required />
          <span className="mt-1 block text-xs font-normal text-slate-500">{t.validHint}</span>
        </label>
        {!hasCustomer && <p className="text-xs text-slate-500">{t.customerHint}</p>}
        {message && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={issuing} className="h-11 rounded-control border border-slate-300 px-4 font-semibold text-slate-700 hover:bg-slate-50">
            {t.cancel}
          </button>
          <button type="submit" disabled={issuing || validUntil === ''} className="inline-flex h-11 items-center gap-2 rounded-control bg-brand-600 px-5 font-bold text-white hover:bg-brand-500 disabled:bg-slate-300">
            <FilePlus2 className="h-5 w-5" aria-hidden /> {issuing ? t.issuing : t.issue}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Shown after the VSDC signed the proforma (PS): number, validity, total, receipt text, PDF. */
export function ProformaIssued({ created, onNew }: { created: CreatedProformaDto; onNew: () => void }) {
  const [showReceipt, setShowReceipt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invoice = created.invoice;
  const download = async () => {
    setError(null);
    try {
      await downloadFile(`/api/v1/proformas/${invoice.id}/pdf`, `proforma-${invoice.invcNo}.pdf`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : en.common.error);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3">
      <div role="dialog" aria-modal="true" aria-label={t.issuedTitle} className="grid max-h-[calc(100vh-24px)] w-full max-w-md gap-3 overflow-y-auto rounded-3xl bg-white px-6 py-5 text-center shadow-pop">
        <span className="mx-auto flex h-11 w-14 items-center justify-center rounded-full bg-sky-100 ring-4 ring-sky-50" aria-hidden>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-600 text-white">
            <Check className="h-5 w-5" strokeWidth={3} />
          </span>
        </span>
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">{t.issuedTitle}</h2>
          <p className="mt-1 text-xs text-slate-600">{t.issuedText}</p>
        </div>
        <dl className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-left text-xs">
          {[
            [t.number, `#${invoice.invcNo} (${invoice.label})`],
            [t.validUntil, invoice.validUntil],
            [t.total, `RWF ${formatAmount(invoice.totals.totAmt)}`],
          ].map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4 py-1.5">
              <dt className="text-slate-500">{label}</dt>
              <dd className="text-right font-semibold text-slate-900" data-testid={`proforma-${label === t.number ? 'number' : label === t.total ? 'total' : 'valid'}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <button type="button" onClick={() => setShowReceipt(!showReceipt)} aria-expanded={showReceipt} className="inline-flex items-center justify-center gap-1 text-sm font-semibold text-brand-700">
          {showReceipt ? t.hideReceipt : t.viewReceipt} <ChevronDown className={clsx('h-4 w-4 transition', showReceipt && 'rotate-180')} aria-hidden />
        </button>
        {showReceipt && <ReceiptPreview text={created.receiptText ?? ''} width={48} className="max-h-64 overflow-auto rounded-lg shadow-sm" />}
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => void download()} className="inline-flex h-11 items-center justify-center gap-2 rounded-control border border-slate-300 font-semibold text-slate-700 hover:bg-slate-50">
            <Download className="h-4 w-4" aria-hidden /> {t.download}
          </button>
          <button type="button" autoFocus onClick={onNew} className="h-11 rounded-control bg-brand-600 font-bold text-white hover:bg-brand-500">
            {t.newProforma}
          </button>
        </div>
      </div>
    </div>
  );
}
