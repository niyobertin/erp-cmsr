import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { CODE_CLASSES, Decimal, type SalesInvoiceDetailDto } from '@cmsr/shared';
import { Button } from '../../components/ui/Button.js';
import { ErrorState, LoadingState } from '../../components/ui/Card.js';
import { Field } from '../../components/ui/Field.js';
import { SearchSelect } from '../../components/ui/SearchSelect.js';
import { Dialog } from '../../components/ui/Popover.js';
import { en } from '../../i18n/en.js';
import { useRraCodes } from '../rra/api.js';
import { refundInvoice, useInvoice, usePaymentMethods } from './api.js';

const t = en.sales.refundDialog;
const money = (value: Decimal.Value) =>
  Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** What is still refundable on a line: sold minus already refunded. */
const left = (line: SalesInvoiceDetailDto['lines'][number]) =>
  Decimal.max(new Decimal(line.qty).minus(line.refundedQty ?? 0), 0);

/**
 * Refund (NR) of a signed sale: choose the quantities, the reason, who receives the money and how it is paid back. The
 * VSDC signs the refund; the receipt prints the original receipt number and minus signs.
 */
export function RefundDialog({
  invoiceId,
  onClose,
  onDone,
}: {
  invoiceId: string | null;
  onClose: () => void;
  onDone: (refund: { label: string; invcNo: number }) => void;
}) {
  const queryClient = useQueryClient();
  const invoice = useInvoice(invoiceId);
  const reasons = useRraCodes(CODE_CLASSES.REFUND_REASON);
  const methods = usePaymentMethods();
  const row = invoice.data;
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [justification, setJustification] = useState('');
  const [recipient, setRecipient] = useState('');
  const [method, setMethod] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    setReason('');
    setJustification('');
    setError(null);
    setKey(crypto.randomUUID());
  }, [invoiceId]);
  useEffect(() => {
    if (!row) return;
    // The refund goes to the client of this invoice (walk-in when none was named) and, by default, covers every item.
    setRecipient(row.custName?.trim() || t.walkIn);
    setQty(Object.fromEntries(row.lines.map((line) => [line.itemId, left(line).toString()])));
  }, [row]);
  useEffect(() => {
    if (!method && methods.data?.[0]) setMethod(methods.data[0].cd);
  }, [methods.data, method]);

  const picked = (row?.lines ?? [])
    .map((line) => ({ line, qty: new Decimal(qty[line.itemId] || 0) }))
    .filter((entry) => entry.qty.greaterThan(0));
  const total = picked.reduce(
    (sum, { line, qty: q }) => sum.plus(new Decimal(line.totalAmt).times(q).dividedBy(line.qty).toDecimalPlaces(2)),
    new Decimal(0),
  );
  const tooMany = (row?.lines ?? []).some((line) => new Decimal(qty[line.itemId] || 0).greaterThan(left(line)));
  const ready = picked.length > 0 && !tooMany && reason && justification.trim() && recipient.trim() && method && total.greaterThan(0);

  const submit = async () => {
    if (!row || !ready) return;
    setSubmitting(true);
    setError(null);
    try {
      const made = await refundInvoice(
        row.id,
        {
          lines: picked.map(({ line, qty: q }) => ({ lineId: line.itemId, qty: q.toNumber() })),
          refundReasonCd: reason,
          justification: justification.trim(),
          recipientName: recipient.trim(),
          payments: [{ methodCd: method, amount: total.toNumber() }],
        },
        key,
      );
      await queryClient.invalidateQueries({ queryKey: ['invoices'] });
      onDone({ label: made.invoice.label, invcNo: made.invoice.invcNo });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : en.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={Boolean(invoiceId)} onClose={onClose} title={row ? t.title(`${row.label} ${row.invcNo}`) : t.titleShort} className="max-w-2xl">
      <div className="space-y-4 p-5">
        {invoice.isLoading && <LoadingState />}
        {invoice.isError && <ErrorState message={invoice.error.message} />}
        {row && (
          <>
            <p className="text-sm text-slate-600">{t.intro}</p>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="px-3 py-2">{t.item}</th>
                    <th className="px-3 py-2 text-right">{t.sold}</th>
                    <th className="px-3 py-2 text-right">{t.refunded}</th>
                    <th className="px-3 py-2 text-right">{t.returnQty}</th>
                  </tr>
                </thead>
                <tbody>
                  {row.lines.map((line) => {
                    const max = left(line);
                    const over = new Decimal(qty[line.itemId] || 0).greaterThan(max);
                    return (
                      <tr key={line.itemSeq} className="border-t border-line">
                        <td className="px-3 py-2">{line.itemName}</td>
                        <td className="px-3 py-2 text-right font-mono">{Number(line.qty)}</td>
                        <td className="px-3 py-2 text-right font-mono">{Number(line.refundedQty ?? 0)}</td>
                        <td className="px-3 py-2 text-right">
                          <input
                            className={`field-input w-24 text-right ${over ? 'field-has-error' : ''}`}
                            inputMode="decimal"
                            aria-label={t.returnQtyFor(line.itemName)}
                            placeholder={`0 – ${max.toNumber()}`}
                            disabled={max.isZero()}
                            value={qty[line.itemId] ?? ''}
                            onChange={(event) => setQty((current) => ({ ...current, [line.itemId]: event.target.value.replace(/[^0-9.]/g, '') }))}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t.reason} required>
                <SearchSelect
                  aria-label={t.reason}
                  value={reason}
                  onChange={setReason}
                  options={[{ value: '', label: en.select.placeholder }, ...(reasons.data ?? []).map((code) => ({ value: code.cd, label: code.name }))]}
                />
              </Field>
              <Field label={t.recipient} required>
                <input className="field-input" value={recipient} onChange={(event) => setRecipient(event.target.value)} />
              </Field>
              <Field label={t.justification} required className="sm:col-span-2">
                <input className="field-input" value={justification} onChange={(event) => setJustification(event.target.value)} placeholder={t.justificationHint} />
              </Field>
              <Field label={t.paidBack} required>
                <SearchSelect
                  aria-label={t.paidBack}
                  value={method}
                  onChange={setMethod}
                  options={(methods.data ?? []).map((m) => ({ value: m.cd, label: m.name }))}
                />
              </Field>
              <div className="flex items-end justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <span className="text-slate-600">{t.total}</span>
                <span className="font-mono text-base font-semibold">{money(total.toFixed(2))}</span>
              </div>
            </div>
            {tooMany && <ErrorState message={t.tooMany} />}
            {error && <ErrorState message={error} />}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>{en.common.cancel}</Button>
              <Button disabled={!ready || submitting} onClick={() => void submit()}>
                {submitting ? t.sending : t.submit}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
